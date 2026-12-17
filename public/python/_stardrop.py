"""Stardrop's in-browser Python runner (runs inside Pyodide, on the page).

Python in the browser shares one thread with the page, so a plain
`while True:` loop would freeze the tab, `input()` couldn't wait for the
student to type, and a pygame loop would never get a chance to draw.

We fix that by rewriting the student's program before running it:

* functions that loop with `while`, call `input()` / `time.sleep()`, or
  call such functions become `async def`, and calls to them are awaited;
* every loop in those functions (and at the top level) gets a cheap
  check that, every so often, hands control back to the browser so it
  can draw, take keystrokes, and notice the Stop button;
* `input()` becomes an inline prompt in the output console, and
  `time.sleep()` / `pygame.time.delay()` wait without blocking.

Functions that must stay synchronous (callbacks handed to turtle or
`sorted`, dunder methods, generators, decorated functions, anything
called from a lambda or comprehension) are left alone, along with
everything they call. In those, `input()` falls back to a browser
prompt box.
"""

import ast
import asyncio
import builtins
import inspect
import linecache
import sys
import time
import traceback

import stardrop_js as _js

FILENAME = "main.py"

# -------------------------------------------------------------------
# Runtime helpers injected into the student's globals
# -------------------------------------------------------------------

_state = {
    "count": 0,
    "last_yield": 0.0,
    "force": False,   # yield at the next loop check
    "frame": False,   # ...and wait for the next screen frame (flip/update)
    "sleep": 0.0,     # pending frame delay from Clock.tick(fps)
}


def request_frame():
    """Called by pygame.display.flip() and turtle's update(): the loop
    pauses until the browser's next frame, so animations run at screen
    speed instead of as fast as the CPU can spin."""
    _state["force"] = True
    _state["frame"] = True


class Stopped(KeyboardInterrupt):
    pass


def _check_stop():
    if _js.stopRequested():
        raise Stopped()


def _sd_due():
    """Cheap per-iteration check: should this loop yield to the browser?"""
    s = _state
    if s["force"]:
        return True
    s["count"] += 1
    if s["count"] < 64:
        return False
    s["count"] = 0
    return time.perf_counter() - s["last_yield"] > 0.015


async def _sd_tick():
    s = _state
    s["force"] = False
    frame = s["frame"]
    s["frame"] = False
    delay = s["sleep"]
    s["sleep"] = 0.0
    turtle_mod = sys.modules.get("turtle")
    if turtle_mod is not None and hasattr(turtle_mod, "_flush"):
        turtle_mod._flush()
        if _js.turtleBacklog() > 400:
            await _js.turtleWait(100)
    if delay > 0:
        # Clock.tick(fps) already paces the loop.
        await _js.sleep(int(delay * 1000))
    elif frame:
        await _js.nextFrame()
    else:
        await _js.sleep(0)
    s["last_yield"] = time.perf_counter()
    _check_stop()


async def _sd_aw(value):
    """Await a value only if it is awaitable (name-based call matching
    can hit a library method that shares a name with a student's async
    function)."""
    if inspect.isawaitable(value):
        return await value
    return value


async def _sd_input(prompt=""):
    sys.stdout.write(str(prompt))
    sys.stdout.flush()
    turtle_mod = sys.modules.get("turtle")
    if turtle_mod is not None and hasattr(turtle_mod, "_flush"):
        turtle_mod._flush()
    text = await _js.requestInput(str(prompt))
    _check_stop()
    if text is None:
        raise EOFError("No input")
    text = str(text)
    # Echo what they typed so the console reads like a terminal.
    sys.stdout.write(text + "\n")
    sys.stdout.flush()
    return text


async def _sd_sleep(seconds=0):
    try:
        ms = max(0, int(float(seconds) * 1000))
    except (TypeError, ValueError):
        ms = 0
    turtle_mod = sys.modules.get("turtle")
    if turtle_mod is not None and hasattr(turtle_mod, "_flush"):
        turtle_mod._flush()
    await _js.sleep(ms)
    _state["last_yield"] = time.perf_counter()
    _check_stop()


def _sync_input(prompt=""):
    """input() inside code that has to stay synchronous: a prompt box."""
    sys.stdout.write(str(prompt))
    sys.stdout.flush()
    text = _js.promptSync(str(prompt))
    if text is None:
        raise EOFError("No input")
    sys.stdout.write(str(text) + "\n")
    return str(text)


# -------------------------------------------------------------------
# The rewrite
# -------------------------------------------------------------------

_SKIP_SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)


def _walk_own(node):
    """Walk a function body without descending into nested scopes."""
    stack = list(ast.iter_child_nodes(node))
    while stack:
        n = stack.pop()
        yield n
        if isinstance(n, _SKIP_SCOPES):
            continue
        stack.extend(ast.iter_child_nodes(n))


def _call_name(call):
    f = call.func
    if isinstance(f, ast.Name):
        return f.id
    if isinstance(f, ast.Attribute):
        return f.attr
    return None


def _is_input(call):
    return isinstance(call.func, ast.Name) and call.func.id == "input"


def _is_sleep(call, user_names):
    f = call.func
    if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name):
        if f.value.id == "time" and f.attr == "sleep":
            return True
    if isinstance(f, ast.Attribute) and f.attr in ("delay", "wait"):
        v = f.value
        if (
            isinstance(v, ast.Attribute)
            and v.attr == "time"
            and isinstance(v.value, ast.Name)
            and v.value.id == "pygame"
        ):
            return "ms"
    if isinstance(f, ast.Name) and f.id == "sleep" and "sleep" not in user_names:
        return True
    return False


def _is_asyncio_run(call):
    f = call.func
    return (
        isinstance(f, ast.Attribute)
        and f.attr == "run"
        and isinstance(f.value, ast.Name)
        and f.value.id == "asyncio"
        and len(call.args) == 1
    )


class _Analysis:
    def __init__(self, tree):
        self.defs = {}          # name -> [FunctionDef]
        self.parent_class = {}  # FunctionDef -> ClassDef | None
        self.must_sync = set()
        self._collect(tree, None)
        self.user_names = set(self.defs)
        self._find_must_sync(tree)

    def _collect(self, node, cls):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.FunctionDef):
                self.defs.setdefault(child.name, []).append(child)
                self.parent_class[child] = cls
                self._collect(child, None)
            elif isinstance(child, ast.ClassDef):
                self._collect(child, child)
            else:
                self._collect(child, cls)

    def _find_must_sync(self, tree):
        names = self.user_names
        call_funcs = set()
        for n in ast.walk(tree):
            if isinstance(n, ast.Call):
                call_funcs.add(id(n.func))

        for n in ast.walk(tree):
            # Referenced as a value (callback, key=, stored for later).
            if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load):
                if n.id in names and id(n) not in call_funcs:
                    self.must_sync.add(n.id)
            elif isinstance(n, ast.Attribute) and isinstance(n.ctx, ast.Load):
                if n.attr in names and id(n) not in call_funcs:
                    self.must_sync.add(n.attr)
            # Called from places that can't await.
            if isinstance(
                n,
                (ast.Lambda, ast.GeneratorExp, ast.ListComp, ast.SetComp, ast.DictComp),
            ):
                for c in ast.walk(n):
                    if isinstance(c, ast.Call):
                        nm = _call_name(c)
                        if nm in names:
                            self.must_sync.add(nm)
            if isinstance(n, ast.ClassDef):
                for stmt in n.body:
                    if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        continue
                    for c in ast.walk(stmt):
                        if isinstance(c, ast.Call):
                            nm = _call_name(c)
                            if nm in names:
                                self.must_sync.add(nm)
            # Default argument values and decorators run synchronously too.
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for expr in list(n.args.defaults) + [
                    d for d in n.args.kw_defaults if d is not None
                ] + list(n.decorator_list):
                    for c in ast.walk(expr):
                        if isinstance(c, ast.Call):
                            nm = _call_name(c)
                            if nm in names:
                                self.must_sync.add(nm)

        for name, defs in self.defs.items():
            for d in defs:
                cls = self.parent_class.get(d)
                if name.startswith("__") and name.endswith("__"):
                    self.must_sync.add(name)
                elif d.decorator_list:
                    self.must_sync.add(name)
                elif any(isinstance(x, (ast.Yield, ast.YieldFrom)) for x in _walk_own(d)):
                    self.must_sync.add(name)
                elif cls is not None and any(
                    isinstance(b, ast.Attribute) for b in cls.bases
                ):
                    # Subclass of a library class (pygame.sprite.Sprite,
                    # turtle.Turtle…): the library may call these itself.
                    self.must_sync.add(name)

        # Anything a synchronous function calls has to stay synchronous.
        changed = True
        while changed:
            changed = False
            for name in list(self.must_sync):
                for d in self.defs.get(name, []):
                    for c in _walk_own(d):
                        if isinstance(c, ast.Call):
                            nm = _call_name(c)
                            if nm in names and nm not in self.must_sync:
                                self.must_sync.add(nm)
                                changed = True

    def async_names(self):
        names = self.user_names
        result = set()
        for name, defs in self.defs.items():
            if name in self.must_sync:
                continue
            for d in defs:
                for n in _walk_own(d):
                    if isinstance(n, ast.While):
                        result.add(name)
                    elif isinstance(n, ast.Call) and (
                        _is_input(n) or _is_sleep(n, names)
                    ):
                        result.add(name)
        changed = True
        while changed:
            changed = False
            for name, defs in self.defs.items():
                if name in result or name in self.must_sync:
                    continue
                for d in defs:
                    if any(
                        isinstance(n, ast.Call) and _call_name(n) in result
                        for n in _walk_own(d)
                    ):
                        result.add(name)
                        changed = True
                        break
        return result


class _Rewriter(ast.NodeTransformer):
    def __init__(self, async_names, user_names):
        self.async_names = async_names
        self.user_names = user_names
        # True while inside a scope that can `await` (module or async def).
        self.ctx = [True]

    # -- scopes ------------------------------------------------------
    def visit_FunctionDef(self, node):
        make_async = node.name in self.async_names
        self.ctx.append(make_async)
        self.generic_visit(node)
        self.ctx.pop()
        if not make_async:
            return node
        new = ast.AsyncFunctionDef(
            **{f: getattr(node, f) for f in node._fields if hasattr(node, f)}
        )
        return ast.copy_location(new, node)

    def visit_AsyncFunctionDef(self, node):
        self.ctx.append(True)
        self.generic_visit(node)
        self.ctx.pop()
        return node

    def _sync_scope(self, node):
        self.ctx.append(False)
        self.generic_visit(node)
        self.ctx.pop()
        return node

    visit_Lambda = _sync_scope
    visit_ClassDef = _sync_scope
    visit_GeneratorExp = _sync_scope
    visit_ListComp = _sync_scope
    visit_SetComp = _sync_scope
    visit_DictComp = _sync_scope

    # -- loops -------------------------------------------------------
    def _tick_stmt(self, near):
        stmt = ast.parse("if _sd_due(): await _sd_tick()").body[0]
        for n in ast.walk(stmt):
            ast.copy_location(n, near)
        return stmt

    def _loop(self, node):
        self.generic_visit(node)
        if self.ctx[-1]:
            node.body.insert(0, self._tick_stmt(node))
        return node

    visit_While = _loop
    visit_For = _loop
    visit_AsyncFor = _loop

    # -- calls -------------------------------------------------------
    def visit_Call(self, node):
        self.generic_visit(node)
        if not self.ctx[-1]:
            return node
        if _is_input(node):
            node.func = ast.copy_location(ast.Name("_sd_input", ast.Load()), node.func)
            return ast.copy_location(ast.Await(node), node)
        sleep = _is_sleep(node, self.user_names)
        if sleep:
            args = node.args
            if sleep == "ms" and args:
                args = [ast.BinOp(args[0], ast.Div(), ast.Constant(1000))]
            call = ast.Call(ast.Name("_sd_sleep", ast.Load()), args, [])
            return ast.copy_location(ast.Await(call), node)
        if _is_asyncio_run(node):
            return ast.copy_location(
                ast.Await(
                    ast.Call(ast.Name("_sd_aw", ast.Load()), [node.args[0]], [])
                ),
                node,
            )
        if _call_name(node) in self.async_names:
            wrapped = ast.Call(ast.Name("_sd_aw", ast.Load()), [node], [])
            return ast.copy_location(ast.Await(wrapped), node)
        return node


def rewrite(source):
    tree = ast.parse(source, FILENAME)
    analysis = _Analysis(tree)
    async_names = analysis.async_names()
    tree = _Rewriter(async_names, analysis.user_names).visit(tree)
    ast.fix_missing_locations(tree)
    return tree


def imported_modules(source):
    try:
        tree = ast.parse(source, FILENAME)
    except SyntaxError:
        return []
    out = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            for a in n.names:
                out.add(a.name.split(".")[0])
        elif isinstance(n, ast.ImportFrom) and n.module and n.level == 0:
            out.add(n.module.split(".")[0])
    return sorted(out)


# -------------------------------------------------------------------
# pygame: pace frames without blocking the page
# -------------------------------------------------------------------

def _patch_pygame():
    import os

    # Keys go to the game only while its canvas has focus, so typing in
    # the code editor never feeds the game.
    os.environ["SDL_EMSCRIPTEN_KEYBOARD_ELEMENT"] = "#sd-python-canvas"
    os.environ["PYGAME_HIDE_SUPPORT_PROMPT"] = "1"
    import pygame

    if getattr(pygame, "_stardrop_patched", False):
        return
    pygame._stardrop_patched = True

    class Clock:
        def __init__(self):
            self._last = time.perf_counter()
            self._time = 0
            self._fps_times = []

        def tick(self, framerate=0):
            now = time.perf_counter()
            if framerate and framerate > 0:
                target = self._last + 1.0 / framerate
                _state["sleep"] = max(0.0, target - now)
            _state["force"] = True
            end = max(now, now + _state["sleep"])
            self._time = int(round((end - self._last) * 1000))
            self._last = end
            self._fps_times.append(end)
            if len(self._fps_times) > 20:
                self._fps_times.pop(0)
            return self._time

        tick_busy_loop = tick

        def get_time(self):
            return self._time

        def get_rawtime(self):
            return self._time

        def get_fps(self):
            t = self._fps_times
            if len(t) < 2 or t[-1] == t[0]:
                return 0.0
            return (len(t) - 1) / (t[-1] - t[0])

    pygame.time.Clock = Clock

    for name in ("flip", "update"):
        original = getattr(pygame.display, name)

        def wrapped(*args, _original=original, **kwargs):
            result = _original(*args, **kwargs)
            request_frame()
            return result

        setattr(pygame.display, name, wrapped)


# -------------------------------------------------------------------
# matplotlib: show() draws the chart as an image in the output console
# -------------------------------------------------------------------

def _patch_matplotlib():
    import matplotlib

    # Pyodide's default backend draws into a floating <div> on the page;
    # render off-screen instead and hand finished PNGs to the console.
    matplotlib.use("Agg", force=True)
    import matplotlib.figure
    import matplotlib.pyplot as plt

    if getattr(plt, "_stardrop_patched", False):
        return
    plt._stardrop_patched = True

    def show(*args, **kwargs):
        _show_figures()

    def figure_show(self, *args, **kwargs):
        _show_figures([self])

    plt.show = show
    matplotlib.figure.Figure.show = figure_show


def _show_figures(figures=None):
    """Send figures (default: every open one) to the console as images,
    then close them, so each chart shows once — like Jupyter."""
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is None:
        return
    import base64
    import io

    if figures is None:
        figures = [plt.figure(n) for n in plt.get_fignums()]
    sys.stdout.flush()
    sys.stderr.flush()
    for fig in figures:
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=100, bbox_inches="tight")
        _js.showImage(
            "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        )
        plt.close(fig)


def _reset_matplotlib():
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is not None:
        try:
            plt.close("all")
        except Exception:
            pass


def _reset_pygame():
    pg = sys.modules.get("pygame")
    if pg is None:
        return
    try:
        pg.quit()
    except Exception:
        pass


# -------------------------------------------------------------------
# Running a program
# -------------------------------------------------------------------

def _print_error(exc):
    if isinstance(exc, SyntaxError):
        lines = []
        if exc.lineno:
            lines.append(f'  File "{FILENAME}", line {exc.lineno}')
        if exc.text:
            text = exc.text.rstrip("\n")
            stripped = text.lstrip()
            lines.append("    " + stripped)
            if exc.offset:
                caret = max(0, exc.offset - 1 - (len(text) - len(stripped)))
                lines.append("    " + " " * caret + "^")
        lines.append(f"{type(exc).__name__}: {exc.msg}")
        sys.stderr.write("\n".join(lines) + "\n")
        return
    frames = [
        f for f in traceback.extract_tb(exc.__traceback__) if f.filename == FILENAME
    ]
    out = []
    if frames:
        out.append("Traceback (most recent call last):")
        out.extend(
            line.rstrip("\n") for line in traceback.format_list(frames)
        )
    out.extend(
        line.rstrip("\n")
        for line in traceback.format_exception_only(type(exc), exc)
    )
    sys.stderr.write("\n".join(out) + "\n")


async def run(source):
    """Run a student's program. Returns "ok", "error" or "stopped"."""
    _state.update(
        count=0, force=False, frame=False, sleep=0.0,
        last_yield=time.perf_counter(),
    )

    # Lets tracebacks quote the student's lines.
    linecache.cache[FILENAME] = (
        len(source), None, source.splitlines(True), FILENAME
    )

    # Fresh turtle world each run.
    sys.modules.pop("turtle", None)
    _reset_pygame()
    _reset_matplotlib()

    try:
        tree = rewrite(source)
        code = compile(
            tree, FILENAME, "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT
        )
    except SyntaxError as exc:
        _print_error(exc)
        return "error"

    imports = imported_modules(source)
    if "pygame" in imports:
        _patch_pygame()
    if "matplotlib" in imports or "seaborn" in imports:
        _patch_matplotlib()

    builtins.input = _sync_input
    env = {
        "__name__": "__main__",
        "__file__": FILENAME,
        "__builtins__": builtins,
        "_sd_due": _sd_due,
        "_sd_tick": _sd_tick,
        "_sd_aw": _sd_aw,
        "_sd_input": _sd_input,
        "_sd_sleep": _sd_sleep,
    }
    status = "ok"
    try:
        result = eval(code, env)
        if inspect.isawaitable(result):
            await result
    except KeyboardInterrupt:
        status = "stopped"
    except SystemExit as exc:
        if exc.code not in (None, 0):
            sys.stderr.write(f"Exited with {exc.code}\n")
    except BaseException as exc:  # noqa: BLE001 — report everything
        _print_error(exc)
        status = "error"
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
        # Charts drawn without plt.show() still appear (unless stopped).
        if status != "stopped":
            try:
                _show_figures()
            except Exception as exc:  # noqa: BLE001
                _print_error(exc)
        turtle_mod = sys.modules.get("turtle")
        if turtle_mod is not None and hasattr(turtle_mod, "_flush"):
            turtle_mod._flush()
    return status


def wants_events():
    """True if the program left turtle key/click/timer handlers behind."""
    turtle_mod = sys.modules.get("turtle")
    return bool(turtle_mod is not None and getattr(turtle_mod, "_has_handlers", lambda: False)())


def uses_turtle():
    return "turtle" in sys.modules and hasattr(sys.modules["turtle"], "_flush")


def uses_pygame_display():
    pg = sys.modules.get("pygame")
    try:
        return bool(pg and pg.display.get_init() and pg.display.get_surface())
    except Exception:
        return False


def stop():
    _reset_pygame()
