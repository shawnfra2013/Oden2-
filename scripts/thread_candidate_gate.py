"""Fixed local test gate for the clean_title scratch benchmark; never deploys."""
import ast
import hashlib
import json
from pathlib import Path
import sys

cases = [
 ("trimmed", "  Check gauge  ", "Check gauge"),
 ("blank", "   ", None),
 ("lower boundary", "A", "A"),
 ("upper boundary", "A" * 40, "A" * 40),
 ("too long", "A" * 41, None),
 ("after trimming", " " + "B" * 40 + " ", "B" * 40),
 ("number", 3, None),
 ("null", None, None),
]
allowed = (ast.Module, ast.Expr, ast.FunctionDef, ast.arguments, ast.arg, ast.If, ast.Return,
           ast.Call, ast.Name, ast.Load, ast.Store, ast.Constant, ast.Compare, ast.LtE,
           ast.Lt, ast.Gt, ast.GtE, ast.Eq, ast.NotEq, ast.And, ast.Or, ast.UnaryOp, ast.Not,
           ast.BoolOp, ast.Assign, ast.Attribute, ast.IfExp)
names = {"value", "str", "isinstance", "len", "clean_title", "text", "title", "clean", "cleaned", "trimmed"}
def verify(source):
    if len(source) > 1500:
        raise ValueError("oversized")
    tree = ast.parse(source)
    if len(tree.body) != 1 or not isinstance(tree.body[0], ast.FunctionDef):
        raise ValueError("one function only")
    fn = tree.body[0]
    if fn.name != "clean_title" or fn.decorator_list or fn.args.defaults or len(fn.args.args) != 1 or fn.args.args[0].arg != "value":
        raise ValueError("signature")
    for n in ast.walk(tree):
        if not isinstance(n, allowed):
            raise ValueError(type(n).__name__)
        if isinstance(n, ast.Expr) and not (isinstance(n.value, ast.Constant) and isinstance(n.value.value, str)):
            raise ValueError("only a literal docstring expression is allowed")
        if isinstance(n, ast.Name) and n.id not in names:
            raise ValueError("name")
        if isinstance(n, ast.Attribute) and (n.attr != "strip" or not isinstance(n.value, ast.Name)):
            raise ValueError("attribute")
        if isinstance(n, ast.Call) and not ((isinstance(n.func, ast.Name) and n.func.id in {"isinstance", "len"})
                                           or (isinstance(n.func, ast.Attribute) and n.func.attr == "strip")):
            raise ValueError("call")
    ns = {"__builtins__": {"isinstance": isinstance, "str": str, "len": len}}
    exec(compile(tree, "<candidate>", "exec"), ns)
    fn = ns["clean_title"]
    return {name: fn(value) == want for name, value, want in cases}

def main():
    if len(sys.argv) != 2:
        print("usage: thread_candidate_gate.py CANDIDATE.py", file=sys.stderr)
        return 2
    path = Path(sys.argv[1])
    try:
        with path.open("rb") as stream:
            raw = stream.read(2001)
        if len(raw) > 2000:
            raise ValueError("oversized candidate")
        results = verify(raw.decode("utf-8"))
        report = {"sha256": hashlib.sha256(raw).hexdigest(), "checks": results,
                  "passed": sum(results.values()), "total": len(results),
                  "verified_for_this_fixture": all(results.values()),
                  "production_promotion_authorized": False}
    except (OSError, UnicodeError, SyntaxError, TypeError, ValueError, AttributeError, NameError) as exc:
        report = {"error": type(exc).__name__, "verified_for_this_fixture": False,
                  "production_promotion_authorized": False}
    print(json.dumps(report))
    return 0 if report["verified_for_this_fixture"] else 1


if __name__ == "__main__":
    sys.exit(main())
