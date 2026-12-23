#!/usr/bin/env python3
"""Merge Zephyr compile_commands.json files into one that clang-tidy can parse.

GCC-only -f/-m flags are dropped, and the compiler's system include dirs are added.

    python3 gen_tidy_db.py <build_dir>... <out.json>
"""
import glob
import json
import os
import shlex
import subprocess
import sys

_FIRMWARE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_SOURCES = tuple(os.path.join(_FIRMWARE, d) + os.sep for d in ("src", "lib", "tests"))


_KEPT_M_FLAGS = ("-mcpu=", "-mthumb", "-mfloat-abi=", "-mfpu=")


def filtered(args):
    return [a for a in args if not a.startswith(("-f", "-m")) or a.startswith(_KEPT_M_FLAGS)]


def isystem_dirs(compiler):
    # GCC's own lib/gcc/<triple>/<ver>/include dirs hold builtin shims clang cannot use.
    out = subprocess.run([compiler, "-E", "-x", "c", "-v", "/dev/null"], capture_output=True, text=True).stderr
    lines = out.splitlines()
    start = lines.index("#include <...> search starts here:") + 1
    end = lines.index("End of search list.")
    dirs = [line.strip() for line in lines[start:end]]
    return ["-isystem" + d for d in dirs if "/lib/gcc/" not in os.path.normpath(d)]


def main():
    build_dirs = sys.argv[1:-1]
    out_path = sys.argv[-1]
    isystem_cache = {}
    merged = []
    for build_dir in build_dirs:
        for path in glob.glob(build_dir + "/**/compile_commands.json", recursive=True):
            with open(path, encoding="utf-8") as f:
                entries = json.load(f)
            for e in entries:
                if not os.path.realpath(e["file"]).startswith(_SOURCES):
                    continue
                args = shlex.split(e["command"]) if "command" in e else e["arguments"]
                compiler = args[0]
                if compiler not in isystem_cache:
                    isystem_cache[compiler] = isystem_dirs(compiler)
                merged.append({"directory": e["directory"], "file": e["file"], "arguments": filtered(args) + isystem_cache[compiler]})
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(merged, f)


if __name__ == "__main__":
    main()
