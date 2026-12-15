"""Stardrop turtle: Python's turtle module, drawn on a browser canvas.

Same API as the standard library's turtle (which needs Tk and can't run
in a browser). Python keeps all the turtle state (position, heading,
pen, fill) and sends drawing commands to the page, which animates them
at each turtle's speed. Key, click and timer handlers work too: the page
calls back into `_dispatch` when they fire.
"""

import json
import math
import sys

import stardrop_js as _js

__all__ = [
    "Turtle", "Pen", "RawTurtle", "RawPen", "Screen", "TurtleScreen",
    "Terminator", "TurtleGraphicsError", "Vec2D",
]


class TurtleGraphicsError(Exception):
    pass


class Terminator(Exception):
    pass


class Vec2D(tuple):
    def __new__(cls, x, y):
        return tuple.__new__(cls, (x, y))

    def __add__(self, other):
        return Vec2D(self[0] + other[0], self[1] + other[1])

    def __sub__(self, other):
        return Vec2D(self[0] - other[0], self[1] - other[1])

    def __mul__(self, other):
        if isinstance(other, Vec2D):
            return self[0] * other[0] + self[1] * other[1]
        return Vec2D(self[0] * other, self[1] * other)

    __rmul__ = __mul__

    def __neg__(self):
        return Vec2D(-self[0], -self[1])

    def __abs__(self):
        return math.hypot(self[0], self[1])

    def rotate(self, angle):
        a = math.radians(angle)
        c, s = math.cos(a), math.sin(a)
        return Vec2D(self[0] * c - self[1] * s, self[0] * s + self[1] * c)

    def __repr__(self):
        return "(%.2f,%.2f)" % self


# -------------------------------------------------------------------
# Command queue → page
# -------------------------------------------------------------------

_queue = []


def _send(*cmd):
    _queue.append(cmd)
    if len(_queue) >= 200:
        _flush()


def _flush():
    if _queue:
        batch = json.dumps(_queue)
        _queue.clear()
        _js.turtleBatch(batch)


# -------------------------------------------------------------------
# Colors
# -------------------------------------------------------------------

_colormode = [1.0]


def _color(args):
    """Normalize turtle color arguments to a CSS color string."""
    if len(args) == 1:
        c = args[0]
    elif len(args) == 3:
        c = tuple(args)
    else:
        raise TurtleGraphicsError("bad color arguments: %r" % (args,))
    if isinstance(c, str):
        s = c.strip()
        if not s:
            return ""
        if s.startswith("#"):
            return s
        return s.replace(" ", "").lower()
    try:
        r, g, b = c
    except (TypeError, ValueError):
        raise TurtleGraphicsError("bad color sequence: %r" % (c,))
    mode = _colormode[0]
    if mode == 1.0:
        if not all(0 <= v <= 1 for v in (r, g, b)):
            raise TurtleGraphicsError(
                "bad color sequence: %r (colormode is 1.0, use values 0-1 "
                "or call colormode(255))" % (c,)
            )
        r, g, b = (round(v * 255) for v in (r, g, b))
    else:
        if not all(0 <= v <= 255 for v in (r, g, b)):
            raise TurtleGraphicsError("bad color sequence: %r" % (c,))
    return "#%02x%02x%02x" % (int(r), int(g), int(b))


def _color_out(css):
    return css


# -------------------------------------------------------------------
# Screen
# -------------------------------------------------------------------

_SPEEDS = {"fastest": 0, "fast": 10, "normal": 6, "slow": 3, "slowest": 1}


class _Screen:
    def __init__(self):
        self._w = 600
        self._h = 450
        self._bg = "white"
        self._turtles = []
        self._keys_release = {}
        self._keys_press = {}
        self._any_press = None
        self._clicks = {}
        self._timers = {}
        self._next_timer = 1
        self._tracer = 1
        self._mode = "standard"

    # -- setup / appearance --
    def setup(self, width=600, height=450, startx=None, starty=None):
        if isinstance(width, float) and width <= 1:
            width = int(1000 * width)
        if isinstance(height, float) and height <= 1:
            height = int(750 * height)
        self._w, self._h = int(width), int(height)
        _send("setup", self._w, self._h)

    def screensize(self, canvwidth=None, canvheight=None, bg=None):
        if canvwidth is None and canvheight is None and bg is None:
            return (self._w, self._h)
        if canvwidth and canvheight:
            self.setup(canvwidth, canvheight)
        if bg is not None:
            self.bgcolor(bg)

    def window_width(self):
        return self._w

    def window_height(self):
        return self._h

    def bgcolor(self, *args):
        if not args:
            return self._bg
        self._bg = _color(args)
        _send("bg", self._bg)

    def bgpic(self, picname=None):
        return "nopic"

    def title(self, titlestring):
        _send("title", str(titlestring))

    def colormode(self, cmode=None):
        if cmode is None:
            return _colormode[0]
        if cmode == 1.0:
            _colormode[0] = 1.0
        elif cmode == 255:
            _colormode[0] = 255
        else:
            raise TurtleGraphicsError("colormode must be 1.0 or 255")

    def mode(self, mode=None):
        if mode is None:
            return self._mode
        self._mode = mode

    def tracer(self, n=None, delay=None):
        if n is None:
            return self._tracer
        self._tracer = n
        _send("tracer", 1 if n else 0)

    def update(self):
        _flush()
        # Pace `while True: ... screen.update()` game loops to the screen.
        runtime = sys.modules.get("_stardrop")
        if runtime is not None:
            runtime.request_frame()

    def delay(self, delay=None):
        return 0

    def register_shape(self, name, shape=None):
        if shape is not None and isinstance(shape, (tuple, list)):
            _send("shape", str(name), [list(map(float, p)) for p in shape])

    addshape = register_shape

    def getshapes(self):
        return ["arrow", "blank", "circle", "classic", "square", "triangle", "turtle"]

    def turtles(self):
        return list(self._turtles)

    def getcanvas(self):
        return None

    # -- clearing --
    def clear(self):
        self._keys_release.clear()
        self._keys_press.clear()
        self._any_press = None
        self._clicks.clear()
        self._timers.clear()
        self._bg = "white"
        _send("clearscreen")
        for t in list(self._turtles):
            t._hidden_reset()

    clearscreen = clear

    def reset(self):
        for t in self._turtles:
            t.reset()

    resetscreen = reset

    # -- events --
    def listen(self, xdummy=None, ydummy=None):
        _send("listen")

    def onkeyrelease(self, fun, key):
        if fun is None:
            self._keys_release.pop(key, None)
        else:
            self._keys_release[key] = fun

    onkey = onkeyrelease

    def onkeypress(self, fun, key=None):
        if key is None:
            self._any_press = fun
        elif fun is None:
            self._keys_press.pop(key, None)
        else:
            self._keys_press[key] = fun

    def onclick(self, fun, btn=1, add=None):
        if fun is None:
            self._clicks.pop(btn, None)
        else:
            self._clicks[btn] = fun

    onscreenclick = onclick

    def ontimer(self, fun, t=0):
        tid = self._next_timer
        self._next_timer += 1
        self._timers[tid] = fun
        _flush()
        _js.turtleTimer(tid, int(t))

    def mainloop(self):
        _flush()

    done = mainloop

    def exitonclick(self):
        self._clicks[1] = lambda x, y: self.bye()
        _flush()

    def bye(self):
        self._keys_release.clear()
        self._keys_press.clear()
        self._any_press = None
        self._clicks.clear()
        self._timers.clear()
        _flush()

    def textinput(self, title, prompt):
        _flush()
        return _js.promptSync("%s\n%s" % (title, prompt))

    def numinput(self, title, prompt, default=None, minval=None, maxval=None):
        _flush()
        raw = _js.promptSync("%s\n%s" % (title, prompt))
        if raw is None:
            return None
        try:
            return float(raw)
        except ValueError:
            return default


_screen = None


def Screen():
    global _screen
    if _screen is None:
        _screen = _Screen()
    return _screen


TurtleScreen = _Screen


def _has_handlers():
    s = _screen
    if s is None:
        return False
    turtle_clicks = any(t._click for t in s._turtles)
    return bool(
        s._keys_release or s._keys_press or s._any_press or s._clicks
        or s._timers or turtle_clicks
    )


def _run_handler(fun, *args):
    try:
        fun(*args)
    except Exception as exc:  # report and keep listening
        import traceback

        frames = [
            f for f in traceback.extract_tb(exc.__traceback__)
            if f.filename == "main.py"
        ]
        lines = []
        if frames:
            lines.append("Traceback (most recent call last):")
            lines.extend(l.rstrip("\n") for l in traceback.format_list(frames))
        lines.extend(
            l.rstrip("\n") for l in traceback.format_exception_only(type(exc), exc)
        )
        sys.stderr.write("\n".join(lines) + "\n")
    _flush()


def _dispatch(kind, a=None, b=None, c=None):
    """Called by the page when a key, click or timer fires."""
    s = _screen
    if s is None:
        return
    if kind == "keydown":
        fun = s._keys_press.get(a)
        if fun is not None:
            _run_handler(fun)
        elif s._any_press is not None:
            _run_handler(s._any_press)
    elif kind == "keyup":
        fun = s._keys_release.get(a)
        if fun is not None:
            _run_handler(fun)
    elif kind == "click":
        x, y, btn = float(a), float(b), int(c or 1)
        for t in reversed(s._turtles):
            if t._click and t._visible and math.hypot(t._x - x, t._y - y) <= 12 * max(t._stretch):
                _run_handler(t._click, x, y)
                return
        fun = s._clicks.get(btn)
        if fun is not None:
            _run_handler(fun, x, y)
    elif kind == "timer":
        fun = s._timers.pop(int(a), None)
        if fun is not None:
            _run_handler(fun)
    _flush()


# -------------------------------------------------------------------
# Turtle
# -------------------------------------------------------------------

_next_id = [1]


class Turtle:
    def __init__(self, shape="classic", undobuffersize=1000, visible=True, canvas=None):
        self.screen = Screen()
        self._id = _next_id[0]
        _next_id[0] += 1
        self.screen._turtles.append(self)
        self._click = None
        self._shape = shape
        self._visible = bool(visible)
        self._init_state()
        self._sync_state()

    def _init_state(self):
        self._x = 0.0
        self._y = 0.0
        self._heading = 0.0
        self._pendown = True
        self._pensize = 1
        self._pencolor = "black"
        self._fillcolor = "black"
        self._speed = 3
        self._filling = False
        self._fill_points = []
        self._fill_lines = []
        self._stretch = (1.0, 1.0)
        self._outline = 1
        self._stamps = 0

    def _sync_state(self):
        _send(
            "turtle", self._id, self._x, self._y, self._heading,
            1 if self._visible else 0, self._shape, self._pencolor,
            self._fillcolor, self._stretch[0], self._stretch[1], self._outline,
        )

    def _hidden_reset(self):
        self._init_state()
        self._click = None
        self._sync_state()

    def _speed_now(self):
        return 0 if not self.screen._tracer else self._speed

    # -- motion --
    def _goto(self, x, y):
        x, y = float(x), float(y)
        _send(
            "move", self._id, self._x, self._y, x, y,
            1 if self._pendown else 0, self._pencolor, self._pensize,
            self._speed_now(), self._heading,
        )
        if self._pendown and self._filling:
            self._fill_lines.append(
                [self._x, self._y, x, y, self._pencolor, self._pensize]
            )
        self._x, self._y = x, y
        if self._filling:
            self._fill_points.append([x, y])

    def forward(self, distance):
        a = math.radians(self._heading)
        self._goto(self._x + distance * math.cos(a), self._y + distance * math.sin(a))

    fd = forward

    def backward(self, distance):
        self.forward(-distance)

    bk = back = backward

    def _turn_to(self, heading):
        _send("turn", self._id, self._heading, heading, self._speed_now())
        self._heading = heading

    def right(self, angle):
        self._turn_to(self._heading - angle)

    rt = right

    def left(self, angle):
        self._turn_to(self._heading + angle)

    lt = left

    def goto(self, x, y=None):
        if y is None:
            x, y = x
        self._goto(x, y)

    setpos = setposition = goto

    def teleport(self, x=None, y=None, *, fill_gap=False):
        was = self._pendown
        self._pendown = False
        self._goto(self._x if x is None else x, self._y if y is None else y)
        self._pendown = was

    def setx(self, x):
        self._goto(x, self._y)

    def sety(self, y):
        self._goto(self._x, y)

    def setheading(self, to_angle):
        current = self._heading % 360
        target = float(to_angle) % 360
        diff = (target - current + 180) % 360 - 180
        self._turn_to(self._heading + diff)

    seth = setheading

    def home(self):
        self._goto(0, 0)
        self.setheading(0)

    def circle(self, radius, extent=None, steps=None):
        if extent is None:
            extent = 360
        if steps is None:
            frac = abs(extent) / 360
            steps = 1 + int(min(11 + abs(radius) / 6.0, 59.0) * frac)
        w = 1.0 * extent / steps
        w2 = 0.5 * w
        length = 2.0 * radius * math.sin(math.radians(w2))
        if radius < 0:
            length, w, w2 = -length, -w, -w2
        # Same polygon approximation as the standard turtle module. The
        # heading rides along on each move, so no separate turn animations.
        self._heading += w2
        for _ in range(steps):
            self.forward(length)
            self._heading += w
        self._heading -= w2
        _send("turn", self._id, self._heading, self._heading, 0)

    def dot(self, size=None, *color):
        if size is None:
            size = max(self._pensize + 4, 2 * self._pensize)
        c = _color(color) if color else self._pencolor
        _send("dot", self._id, self._x, self._y, float(size), c)

    def stamp(self):
        self._stamps += 1
        _send("stamp", self._id)
        return self._stamps

    def clearstamp(self, stampid):
        pass

    def clearstamps(self, n=None):
        pass

    def speed(self, speed=None):
        if speed is None:
            return self._speed
        if isinstance(speed, str):
            speed = _SPEEDS.get(speed, 6)
        speed = int(round(speed))
        if not 0.5 < speed < 10.5:
            speed = 0
        self._speed = speed

    def degrees(self, fullcircle=360.0):
        pass

    def radians(self):
        raise TurtleGraphicsError("radians() isn't supported here; use degrees")

    # -- state --
    def position(self):
        return Vec2D(self._x, self._y)

    pos = position

    def xcor(self):
        return self._x

    def ycor(self):
        return self._y

    def heading(self):
        return self._heading % 360

    def towards(self, x, y=None):
        if y is None:
            if isinstance(x, Turtle):
                x, y = x._x, x._y
            else:
                x, y = x
        return math.degrees(math.atan2(y - self._y, x - self._x)) % 360

    def distance(self, x, y=None):
        if y is None:
            if isinstance(x, Turtle):
                x, y = x._x, x._y
            else:
                x, y = x
        return math.hypot(x - self._x, y - self._y)

    # -- pen --
    def pendown(self):
        self._pendown = True

    pd = down = pendown

    def penup(self):
        self._pendown = False

    pu = up = penup

    def isdown(self):
        return self._pendown

    def pensize(self, width=None):
        if width is None:
            return self._pensize
        self._pensize = width

    width = pensize

    def pencolor(self, *args):
        if not args:
            return _color_out(self._pencolor)
        self._pencolor = _color(args)
        self._sync_state()

    def fillcolor(self, *args):
        if not args:
            return _color_out(self._fillcolor)
        self._fillcolor = _color(args)
        self._sync_state()

    def color(self, *args):
        if not args:
            return (self._pencolor, self._fillcolor)
        if len(args) == 1:
            self._pencolor = self._fillcolor = _color(args)
        elif len(args) == 2:
            self._pencolor = _color(args[:1])
            self._fillcolor = _color(args[1:])
        elif len(args) == 3:
            self._pencolor = self._fillcolor = _color(args)
        else:
            raise TurtleGraphicsError("bad color arguments")
        self._sync_state()

    def pen(self, pen=None, **pendict):
        if pen is None and not pendict:
            return {
                "shown": self._visible, "pendown": self._pendown,
                "pencolor": self._pencolor, "fillcolor": self._fillcolor,
                "pensize": self._pensize, "speed": self._speed,
            }
        d = dict(pen or {}, **pendict)
        if "shown" in d:
            self._visible = bool(d["shown"])
        if "pendown" in d:
            self._pendown = bool(d["pendown"])
        if "pencolor" in d:
            self._pencolor = _color((d["pencolor"],))
        if "fillcolor" in d:
            self._fillcolor = _color((d["fillcolor"],))
        if "pensize" in d:
            self._pensize = d["pensize"]
        if "speed" in d:
            self.speed(d["speed"])
        self._sync_state()

    def filling(self):
        return self._filling

    def begin_fill(self):
        self._filling = True
        self._fill_points = [[self._x, self._y]]
        self._fill_lines = []

    def end_fill(self):
        if self._filling and len(self._fill_points) > 2:
            _send("fill", self._id, self._fill_points, self._fillcolor, self._fill_lines)
        self._filling = False
        self._fill_points = []
        self._fill_lines = []

    def write(self, arg, move=False, align="left", font=("Arial", 8, "normal")):
        family = font[0] if len(font) > 0 else "Arial"
        size = font[1] if len(font) > 1 else 8
        style = font[2] if len(font) > 2 else "normal"
        _send(
            "write", self._id, self._x, self._y, str(arg), align, family,
            size, style, self._pencolor,
        )
        if move:
            # Rough width estimate; real Tk measures the text.
            self._x += len(str(arg)) * size * 0.6

    def clear(self):
        _send("clear", self._id)

    def reset(self):
        _send("clear", self._id)
        self._init_state()
        self._sync_state()

    # -- appearance --
    def showturtle(self):
        self._visible = True
        self._sync_state()

    st = showturtle

    def hideturtle(self):
        self._visible = False
        self._sync_state()

    ht = hideturtle

    def isvisible(self):
        return self._visible

    def shape(self, name=None):
        if name is None:
            return self._shape
        self._shape = name
        self._sync_state()

    def shapesize(self, stretch_wid=None, stretch_len=None, outline=None):
        if stretch_wid is None and stretch_len is None and outline is None:
            return (self._stretch[0], self._stretch[1], self._outline)
        if stretch_wid is not None and stretch_len is None:
            stretch_len = stretch_wid
        sw = self._stretch[0] if stretch_wid is None else float(stretch_wid)
        sl = self._stretch[1] if stretch_len is None else float(stretch_len)
        self._stretch = (sw, sl)
        if outline is not None:
            self._outline = outline
        self._sync_state()

    turtlesize = shapesize

    def getscreen(self):
        return self.screen

    def getturtle(self):
        return self

    getpen = getturtle

    def clone(self):
        t = Turtle(shape=self._shape, visible=self._visible)
        for k in (
            "_x", "_y", "_heading", "_pendown", "_pensize", "_pencolor",
            "_fillcolor", "_speed", "_stretch", "_outline",
        ):
            setattr(t, k, getattr(self, k))
        t._sync_state()
        return t

    def onclick(self, fun, btn=1, add=None):
        self._click = fun

    def onrelease(self, fun, btn=1, add=None):
        pass

    def ondrag(self, fun, btn=1, add=None):
        pass

    def undo(self):
        pass

    def setundobuffer(self, size):
        pass

    def undobufferentries(self):
        return 0


Pen = RawTurtle = RawPen = Turtle


# -------------------------------------------------------------------
# Module-level functions: the default turtle and the screen
# -------------------------------------------------------------------

_default = None


def getturtle():
    global _default
    if _default is None:
        _default = Turtle()
    return _default


getpen = getturtle


def _make_turtle_func(name):
    def f(*args, **kwargs):
        return getattr(getturtle(), name)(*args, **kwargs)

    f.__name__ = name
    return f


def _make_screen_func(name):
    def f(*args, **kwargs):
        return getattr(Screen(), name)(*args, **kwargs)

    f.__name__ = name
    return f


_TURTLE_FUNCS = [
    "forward", "fd", "backward", "bk", "back", "right", "rt", "left", "lt",
    "goto", "setpos", "setposition", "teleport", "setx", "sety",
    "setheading", "seth", "home", "circle", "dot", "stamp", "clearstamp",
    "clearstamps", "speed", "degrees", "radians", "position", "pos", "xcor",
    "ycor", "heading", "towards", "distance", "pendown", "pd", "down",
    "penup", "pu", "up", "isdown", "pensize", "width", "pencolor",
    "fillcolor", "color", "pen", "filling", "begin_fill", "end_fill",
    "write", "showturtle", "st", "hideturtle", "ht", "isvisible", "shape",
    "shapesize", "turtlesize", "onclick", "onrelease", "ondrag", "undo",
    "setundobuffer", "undobufferentries", "clone", "getscreen",
]

_SCREEN_FUNCS = [
    "setup", "screensize", "window_width", "window_height", "bgcolor",
    "bgpic", "title", "colormode", "mode", "tracer", "update", "delay",
    "register_shape", "addshape", "getshapes", "turtles", "getcanvas",
    "clearscreen", "resetscreen", "listen", "onkey", "onkeyrelease",
    "onkeypress", "onscreenclick", "ontimer", "mainloop", "done",
    "exitonclick", "bye", "textinput", "numinput",
]

for _n in _TURTLE_FUNCS:
    globals()[_n] = _make_turtle_func(_n)
    __all__.append(_n)
for _n in _SCREEN_FUNCS:
    globals()[_n] = _make_screen_func(_n)
    __all__.append(_n)

__all__ += ["getturtle", "getpen", "clear", "reset"]


def clear():
    getturtle().clear()


def reset():
    getturtle().reset()
