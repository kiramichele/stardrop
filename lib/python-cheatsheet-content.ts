// Client-safe: reference content for the Python cheat sheet at
// /cheatsheet?lang=python. Covers what a CS Principles class uses: core
// Python, plus turtle and pygame as they run in Stardrop's browser Python.

import type { CheatSection } from "./cheatsheet-content";

export const PYTHON_SECTIONS: CheatSection[] = [
  {
    id: "py-variables",
    title: "Variables & types",
    intro:
      "No type declarations: a variable is created the first time you assign to it.",
    entries: [
      {
        term: "int",
        signature: "score = 0",
        description: "Whole number. Can be as big as you like.",
      },
      {
        term: "float",
        signature: "speed = 4.5",
        description: "Decimal number.",
      },
      {
        term: "str",
        signature: 'name = "Ada"   # or \'Ada\'',
        description: "Text. Single or double quotes both work.",
      },
      {
        term: "bool",
        signature: "is_alive = True",
        description: "True or False, with a capital letter.",
      },
      {
        term: "None",
        signature: "winner = None",
        description: "\"Nothing here yet.\" Check it with `is None`.",
      },
      {
        term: "type()",
        signature: "type(42)   # <class 'int'>",
        description: "Ask Python what type a value is.",
      },
      {
        term: "Converting",
        signature: 'int("42")  ·  float("3.5")  ·  str(10)  ·  bool(0)',
        description:
          "Turn one type into another. int() fails with ValueError if the text isn't a whole number.",
      },
      {
        term: "Naming",
        signature: "player_score = 0     # snake_case\nMAX_LIVES = 3        # constant (by convention)",
        description:
          "Names use lowercase_with_underscores. ALL_CAPS means \"don't change this\".",
      },
    ],
  },
  {
    id: "py-io",
    title: "Input & output",
    entries: [
      {
        term: "print()",
        signature: 'print("Score:", score)\nprint("a", "b", sep="-")   # a-b\nprint("no newline", end="")',
        description:
          "Show values in the output area. Several values are separated by spaces.",
      },
      {
        term: "f-strings",
        signature: 'print(f"{name} has {score} points")\nprint(f"{price:.2f}")   # 2 decimal places',
        description: "Put f before the quotes to drop values straight into text.",
      },
      {
        term: "input()",
        signature: 'name = input("What is your name? ")',
        description:
          "Wait for the user to type a line. Always returns a str, so convert numbers yourself.",
        example: 'age = int(input("Age: "))\nprint(f"Next year you\'ll be {age + 1}")',
      },
    ],
  },
  {
    id: "py-operators",
    title: "Operators",
    entries: [
      {
        term: "Math",
        signature: "+  -  *  /     7 / 2  → 3.5\n//            7 // 2 → 3   (whole-number division)\n%             7 % 2  → 1   (remainder)\n**            2 ** 3 → 8   (power)",
        description: "/ always gives a float. Use // when you want a whole number.",
      },
      {
        term: "Shortcuts",
        signature: "score += 10   # score = score + 10\nlives -= 1",
        description: "Also *=, /=, //=, %=. Python has no ++ or --.",
      },
      {
        term: "Comparison",
        signature: "==  !=  <  >  <=  >=",
        description: "Give True or False. Use == to compare; a single = assigns.",
      },
      {
        term: "Logic",
        signature: "and   or   not",
        description: "Spelled out as words, not && || !.",
        example: "if age >= 13 and not banned:\n    print(\"Welcome!\")",
      },
      {
        term: "in",
        signature: '"a" in "cat"   # True\n3 in [1, 2, 3]  # True',
        description: "Is this inside that string, list, or dictionary?",
      },
    ],
  },
  {
    id: "py-conditionals",
    title: "If / elif / else",
    intro:
      "Indentation (4 spaces) decides what's inside a block. The line before a block ends with a colon.",
    entries: [
      {
        term: "if",
        signature: 'if score >= 90:\n    print("A")\nelif score >= 80:\n    print("B")\nelse:\n    print("Keep going")',
        description: "Checks top to bottom and runs only the first block that's True.",
      },
      {
        term: "One-line if",
        signature: 'label = "even" if n % 2 == 0 else "odd"',
        description: "Pick between two values in one line.",
      },
    ],
  },
  {
    id: "py-loops",
    title: "Loops",
    entries: [
      {
        term: "for … in range()",
        signature: "for i in range(5):        # 0 1 2 3 4\nfor i in range(1, 6):     # 1 2 3 4 5\nfor i in range(10, 0, -2): # 10 8 6 4 2",
        description: "range(start, stop, step). Stop is never included.",
      },
      {
        term: "for … in a list",
        signature: "for name in names:\n    print(name)",
        description: "Visit each item in a list, string, or dictionary.",
      },
      {
        term: "enumerate()",
        signature: "for i, name in enumerate(names):\n    print(i, name)",
        description: "Get the position and the item together.",
      },
      {
        term: "while",
        signature: "while lives > 0:\n    play_round()",
        description: "Repeat as long as the condition is True. Press Stop if it never ends.",
      },
      {
        term: "break / continue",
        signature: "break      # leave the loop now\ncontinue   # skip to the next round",
        description: "",
        example: 'while True:\n    guess = input("Guess: ")\n    if guess == "quit":\n        break',
      },
    ],
  },
  {
    id: "py-strings",
    title: "Strings",
    entries: [
      {
        term: "Indexing & slicing",
        signature: 'word = "python"\nword[0]     # "p"\nword[-1]    # "n" (last)\nword[0:3]   # "pyt"\nword[::-1]  # "nohtyp" (reversed)',
        description: "Positions start at 0. Slices stop before the second number.",
      },
      {
        term: "len()",
        signature: 'len("hello")   # 5',
        description: "How many characters.",
      },
      {
        term: "Common methods",
        signature: '.upper()  .lower()  .strip()\n.replace("a", "b")\n.split(",")   → list\n", ".join(items) → str\n.startswith("x")  .find("x")  .count("x")',
        description: "Strings never change in place; methods return a new string.",
        example: 'answer = input("y/n? ").strip().lower()\nif answer == "y":\n    print("Yes!")',
      },
      {
        term: "Loop over characters",
        signature: 'for ch in "hello":\n    print(ch)',
        description: "",
      },
    ],
  },
  {
    id: "py-lists",
    title: "Lists",
    intro: "An ordered collection you can change. Indexing and slicing work like strings.",
    entries: [
      {
        term: "Create",
        signature: 'scores = [90, 85, 77]\nempty = []\ngrid = [[0] * 3 for _ in range(3)]',
        description: "",
      },
      {
        term: "Add & remove",
        signature: "scores.append(100)      # add to the end\nscores.insert(0, 50)    # add at position 0\nscores.remove(85)       # remove first 85\nlast = scores.pop()     # remove and return the last\ndel scores[0]",
        description: "",
      },
      {
        term: "Useful functions",
        signature: "len(scores)  sum(scores)  max(scores)  min(scores)\nsorted(scores)          # new sorted list\nscores.sort()           # sort in place\nscores.reverse()\nscores.index(77)        # position of 77",
        description: "",
      },
      {
        term: "List comprehension",
        signature: "squares = [n * n for n in range(5)]\nevens = [n for n in nums if n % 2 == 0]",
        description: "Build a new list from a loop in one line.",
      },
      {
        term: "Tuple",
        signature: "point = (3, 4)\nx, y = point",
        description: "Like a list, but it can't be changed.",
      },
    ],
  },
  {
    id: "py-dicts",
    title: "Dictionaries",
    intro: "Look up a value by its key.",
    entries: [
      {
        term: "Create & use",
        signature: 'ages = {"Ada": 36, "Alan": 41}\nages["Grace"] = 85      # add or change\nprint(ages["Ada"])      # 36\ndel ages["Alan"]',
        description: "Asking for a key that isn't there raises KeyError.",
      },
      {
        term: ".get()",
        signature: 'ages.get("Bob", 0)   # 0 if "Bob" is missing',
        description: "Safe lookup with a fallback.",
      },
      {
        term: "Loop",
        signature: "for name, age in ages.items():\n    print(name, age)",
        description: "Also .keys() and .values().",
      },
      {
        term: "Counting",
        signature: "counts = {}\nfor word in words:\n    counts[word] = counts.get(word, 0) + 1",
        description: "A very common pattern.",
      },
    ],
  },
  {
    id: "py-functions",
    title: "Functions",
    entries: [
      {
        term: "def",
        signature: 'def greet(name):\n    return f"Hi, {name}!"\n\nmessage = greet("Ada")',
        description: "Without return, a function gives back None.",
      },
      {
        term: "Default values",
        signature: 'def greet(name, greeting="Hello"):\n    print(greeting, name)\n\ngreet("Ada")\ngreet("Ada", greeting="Hey")',
        description: "Parameters with defaults go last.",
      },
      {
        term: "Return several values",
        signature: "def min_max(nums):\n    return min(nums), max(nums)\n\nlo, hi = min_max([4, 1, 9])",
        description: "",
      },
      {
        term: "Scope",
        signature: "score = 0\n\ndef add_point():\n    global score\n    score += 1",
        description:
          "Variables made inside a function stay inside it. global lets a function change an outside variable.",
      },
    ],
  },
  {
    id: "py-classes",
    title: "Classes",
    entries: [
      {
        term: "class",
        signature: 'class Dog:\n    def __init__(self, name):\n        self.name = name\n        self.tricks = []\n\n    def add_trick(self, trick):\n        self.tricks.append(trick)\n\nrex = Dog("Rex")\nrex.add_trick("sit")',
        description:
          "__init__ runs when you create an object. Every method takes self first.",
      },
      {
        term: "Inheritance",
        signature: "class Puppy(Dog):\n    def __init__(self, name):\n        super().__init__(name)\n        self.age = 0",
        description: "Puppy gets everything Dog has, and can add more.",
      },
    ],
  },
  {
    id: "py-errors",
    title: "Errors",
    entries: [
      {
        term: "try / except",
        signature: 'try:\n    n = int(input("Number: "))\nexcept ValueError:\n    print("That\'s not a number")',
        description: "Catch an error instead of crashing.",
      },
      {
        term: "Common errors",
        signature: "SyntaxError       typo, missing : or )\nIndentationError  spaces don't line up\nNameError         misspelled or undefined name\nTypeError         wrong type, like \"3\" + 4\nIndexError        list position doesn't exist\nKeyError          dictionary key doesn't exist\nValueError        int(\"abc\")",
        description:
          "Read the last line of the error first, then the line number above it.",
      },
    ],
  },
  {
    id: "py-modules",
    title: "random, math & time",
    entries: [
      {
        term: "random",
        signature: 'import random\nrandom.randint(1, 6)          # 1–6, both included\nrandom.random()               # 0.0 up to 1.0\nrandom.choice(["a", "b"])\nrandom.shuffle(my_list)',
        description: "",
      },
      {
        term: "math",
        signature: "import math\nmath.sqrt(16)   math.pi   math.floor(2.7)   math.ceil(2.1)",
        description: "Also abs(-5) and round(2.567, 2) without importing.",
      },
      {
        term: "time.sleep()",
        signature: "import time\ntime.sleep(0.5)   # wait half a second",
        description: "Pause the program.",
      },
    ],
  },
];

export const TURTLE_SECTION: CheatSection = {
  id: "py-turtle",
  title: "Turtle",
  intro:
    "A turtle with a pen walks around the canvas. The center is (0, 0), and heading 0 points right.",
  entries: [
    {
      term: "Set up",
      signature: 'import turtle\nt = turtle.Turtle()\nscreen = turtle.Screen()\nscreen.bgcolor("lightblue")',
      description: "",
    },
    {
      term: "Move",
      signature: "t.forward(100)   t.backward(50)\nt.left(90)       t.right(45)\nt.goto(0, 100)   t.setheading(90)\nt.home()",
      description: "Short forms: fd, bk, lt, rt.",
    },
    {
      term: "Pen",
      signature: 't.penup()   t.pendown()\nt.pensize(3)\nt.color("red")\nt.color("black", "yellow")   # pen, fill',
      description: "Lift the pen to move without drawing.",
    },
    {
      term: "Shapes & fill",
      signature: 't.begin_fill()\nt.circle(50)\nt.end_fill()\nt.dot(20, "blue")',
      description: "circle(radius, extent) draws an arc when extent is under 360.",
    },
    {
      term: "Speed & look",
      signature: 't.speed(0)        # 1 slow … 10 fast, 0 instant\nt.shape("turtle") # arrow, turtle, circle, square, triangle\nt.hideturtle()',
      description: "",
    },
    {
      term: "Text",
      signature: 't.write("Hello!", font=("Arial", 16, "normal"))',
      description: "",
    },
    {
      term: "Example: a star",
      signature: "",
      description: "",
      example: 'import turtle\nt = turtle.Turtle()\nt.color("gold")\nt.begin_fill()\nfor _ in range(5):\n    t.forward(150)\n    t.right(144)\nt.end_fill()',
    },
    {
      term: "Keys & clicks",
      signature: 'screen.onkey(move_up, "Up")\nscreen.onclick(on_click)   # on_click(x, y)\nscreen.ontimer(tick, 100)  # call tick() in 100 ms\nscreen.listen()',
      description:
        "Click the drawing first so it gets your key presses. Key names: Up, Down, Left, Right, space, a–z.",
    },
    {
      term: "Smooth animation",
      signature: "screen.tracer(0)   # draw nothing until update()\nwhile True:\n    # move things…\n    screen.update()",
      description: "For games: turn off auto-drawing, then call update() once per frame.",
    },
  ],
};

export const PYGAME_SECTION: CheatSection = {
  id: "py-pygame",
  title: "pygame",
  intro:
    "For real games. (0, 0) is the top-left corner and y grows downward. Click the game window to give it the keyboard.",
  entries: [
    {
      term: "Game loop",
      signature: "",
      description: "Every pygame program has this shape.",
      example:
        'import pygame\npygame.init()\nscreen = pygame.display.set_mode((400, 300))\nclock = pygame.time.Clock()\nx = 200\n\nrunning = True\nwhile running:\n    for event in pygame.event.get():\n        if event.type == pygame.QUIT:\n            running = False\n\n    keys = pygame.key.get_pressed()\n    if keys[pygame.K_LEFT]:\n        x -= 4\n    if keys[pygame.K_RIGHT]:\n        x += 4\n\n    screen.fill((30, 30, 50))\n    pygame.draw.circle(screen, (255, 200, 0), (x, 150), 20)\n    pygame.display.flip()\n    clock.tick(60)',
    },
    {
      term: "Colors",
      signature: '(255, 0, 0)   # red as (R, G, B), each 0–255\n"tomato"       # named colors work too',
      description: "",
    },
    {
      term: "Drawing",
      signature: "pygame.draw.rect(screen, color, (x, y, w, h))\npygame.draw.circle(screen, color, (x, y), radius)\npygame.draw.line(screen, color, (x1, y1), (x2, y2), width)\npygame.draw.polygon(screen, color, [(x1, y1), …])",
      description: "Draw everything, then call pygame.display.flip() to show the frame.",
    },
    {
      term: "Rect & collisions",
      signature: "player = pygame.Rect(50, 50, 40, 40)\nplayer.x += 5\nif player.colliderect(enemy):\n    print(\"Hit!\")",
      description: "Also .collidepoint((x, y)), .center, .left, .right, .top, .bottom.",
    },
    {
      term: "Key presses",
      signature: "if event.type == pygame.KEYDOWN:\n    if event.key == pygame.K_SPACE:\n        jump()",
      description:
        "KEYDOWN fires once per press. key.get_pressed() is for keys held down. Keys: K_UP, K_DOWN, K_LEFT, K_RIGHT, K_SPACE, K_a … K_z.",
    },
    {
      term: "Mouse",
      signature: "if event.type == pygame.MOUSEBUTTONDOWN:\n    mx, my = event.pos",
      description: "pygame.mouse.get_pos() gives the position at any time.",
    },
    {
      term: "Text",
      signature: 'font = pygame.font.Font(None, 36)\nlabel = font.render(f"Score: {score}", True, (255, 255, 255))\nscreen.blit(label, (10, 10))',
      description: "Make the font once, before the loop.",
    },
    {
      term: "clock.tick(60)",
      signature: "dt = clock.tick(60)   # ms since last frame",
      description: "Caps the game at 60 frames per second.",
    },
  ],
};

export const DATA_SECTION: CheatSection = {
  id: "py-data",
  title: "Data & charts",
  intro:
    "Upload a CSV under Files, open it by name, and chart it with matplotlib. Charts appear in the output below your program. The first run takes a few seconds to load the libraries.",
  entries: [
    {
      term: "Read a CSV (csv module)",
      signature:
        'import csv\nwith open("data.csv") as f:\n    for row in csv.DictReader(f):\n        print(row["name"], row["score"])',
      description: "Each row is a dictionary keyed by the header row. Values are strings: use int() or float().",
    },
    {
      term: "Read a CSV (pandas)",
      signature:
        'import pandas as pd\ndf = pd.read_csv("data.csv")\nprint(df.head())      # first 5 rows\nprint(df["score"].mean())',
      description: "A DataFrame is a table. df[\"column\"] picks a column.",
    },
    {
      term: "Filter & sort",
      signature:
        'passing = df[df["score"] >= 70]\ndf.sort_values("score", ascending=False)\ndf.groupby("period")["score"].mean()',
      description: "",
    },
    {
      term: "Line chart",
      signature: "",
      description: "Every chart has this shape: draw, label, show.",
      example:
        'import matplotlib.pyplot as plt\n\nyears = [2020, 2021, 2022, 2023]\nusers = [5, 12, 30, 41]\n\nplt.plot(years, users, marker="o")\nplt.title("Users per year")\nplt.xlabel("Year")\nplt.ylabel("Users (millions)")\nplt.show()',
    },
    {
      term: "Other charts",
      signature:
        'plt.bar(names, counts)\nplt.scatter(xs, ys)\nplt.hist(scores, bins=10)\nplt.pie(sizes, labels=names, autopct="%1.0f%%")',
      description: "",
    },
    {
      term: "Chart straight from pandas",
      signature:
        'df.plot(x="month", y="sales", kind="bar")\nplt.show()',
      description: 'kind can be "line", "bar", "barh", "hist", "scatter" or "pie".',
    },
    {
      term: "Style",
      signature:
        'plt.plot(xs, ys, color="tomato", label="2024")\nplt.legend()\nplt.grid(True)\nplt.figure(figsize=(8, 4))   # before drawing: width, height',
      description: "",
    },
    {
      term: "Several charts",
      signature:
        "fig, (ax1, ax2) = plt.subplots(1, 2)\nax1.bar(names, counts)\nax2.plot(xs, ys)\nplt.show()",
      description: "Each plt.show() shows the charts drawn so far, then starts fresh.",
    },
  ],
};

/**
 * AP CSP exam reference-sheet pseudocode, each construct next to its
 * Python equivalent. Lists start at index 1 in pseudocode, 0 in Python.
 */
export const PSEUDOCODE_SECTION: CheatSection = {
  id: "py-pseudocode",
  title: "AP CSP pseudocode → Python",
  intro:
    "The pseudocode from the AP CSP exam reference sheet, with the matching Python. Use the ← ≠ ≤ ≥ buttons above the pseudocode editor, or type <- != <= >=.",
  entries: [
    {
      term: "Assign",
      signature: "a ← expression",
      description: "",
      example: "a = expression",
    },
    {
      term: "DISPLAY / INPUT",
      signature: "DISPLAY(expression)\nname ← INPUT()",
      description: "DISPLAY shows a value followed by a space.",
      example: 'print(expression, end=" ")\nname = input()',
    },
    {
      term: "Math",
      signature: "a + b   a - b   a * b   a / b\na MOD b\nRANDOM(a, b)",
      description: "RANDOM includes both a and b.",
      example: "a + b   a - b   a * b   a / b\na % b\nrandom.randint(a, b)",
    },
    {
      term: "Compare & logic",
      signature: "a = b   a ≠ b   a < b   a ≤ b   a > b   a ≥ b\nNOT c   c AND d   c OR d",
      description: "= compares in pseudocode; only ← assigns.",
      example: "a == b  a != b  a < b  a <= b  a > b  a >= b\nnot c   c and d   c or d",
    },
    {
      term: "IF / ELSE",
      signature: "IF(condition)\n{\n    <block>\n}\nELSE\n{\n    <block>\n}",
      description: "",
      example: "if condition:\n    <block>\nelse:\n    <block>",
    },
    {
      term: "REPEAT n TIMES",
      signature: "REPEAT n TIMES\n{\n    <block>\n}",
      description: "",
      example: "for i in range(n):\n    <block>",
    },
    {
      term: "REPEAT UNTIL",
      signature: "REPEAT UNTIL(condition)\n{\n    <block>\n}",
      description: "Stops when the condition becomes true; Python's while runs while it's true, so flip it with not.",
      example: "while not condition:\n    <block>",
    },
    {
      term: "Lists",
      signature: "aList ← [1, 2, 3]\naList[i]\nAPPEND(aList, value)\nINSERT(aList, i, value)\nREMOVE(aList, i)\nLENGTH(aList)",
      description: "Pseudocode lists start at index 1, so aList[1] is the first item. In Python that's aList[0].",
      example: "a_list = [1, 2, 3]\na_list[i - 1]\na_list.append(value)\na_list.insert(i - 1, value)\na_list.pop(i - 1)\nlen(a_list)",
    },
    {
      term: "FOR EACH",
      signature: "FOR EACH item IN aList\n{\n    <block>\n}",
      description: "",
      example: "for item in a_list:\n    <block>",
    },
    {
      term: "PROCEDURE / RETURN",
      signature: "PROCEDURE name(p1, p2)\n{\n    <block>\n    RETURN(expression)\n}",
      description: "",
      example: "def name(p1, p2):\n    <block>\n    return expression",
    },
  ],
};

export const PYTHON_TIPS_SECTION: CheatSection = {
  id: "py-tips",
  title: "Tips",
  entries: [
    {
      term: "Indentation matters",
      signature: "",
      description:
        "Python uses indentation instead of { }. Use 4 spaces, and keep every line in a block lined up.",
    },
    {
      term: "Comments",
      signature: '# one line\n"""\nSeveral lines\n"""',
      description: "",
    },
    {
      term: "Stuck in a loop?",
      signature: "",
      description:
        "Press Stop. Then check that something inside the while loop changes the condition.",
    },
    {
      term: "Debug with print",
      signature: 'print("x is", x)',
      description: "Print values as the program runs to see where it goes wrong.",
    },
  ],
};
