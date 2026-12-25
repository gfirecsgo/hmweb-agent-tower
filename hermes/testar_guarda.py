"""Regras do hmweb-guarda, sem Hermes: python3 hermes/testar_guarda.py"""
import importlib.util
import json
import os
import pathlib
import tempfile

spec = importlib.util.spec_from_file_location("guarda", pathlib.Path(__file__).parent / "hmweb-guarda" / "__init__.py")
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
d = os.path.realpath(tempfile.mkdtemp())
os.environ["HERMES_WRITE_SAFE_ROOT"] = d
f = d + "/index.html"


def info(r):
    assert r["action"] == "approve" and r["message"].startswith(g.MARK)
    return json.loads(r["message"][len(g.MARK):])


def write(text, path=f):
    return g.guard("write_file", {"path": path, "content": text})


def patch(old, new):
    return g.guard("patch", {"path": f, "mode": "replace", "old_string": old, "new_string": new})


# O que o pedido conta.
r = info(write("a\nb\n"))
assert r["acao"] == "novo" and r["antes"] is None and r["vale"] == "tarefa"
open(f, "w").write("a\nb\n")
r = info(write("a\nc\nd\n"))
assert r["acao"] == "substitui" and r["linhas"] == [2, 1] and r["antes"] == 4
assert info(patch("b", "z"))["conteudo"] == "a\nz\n"
assert "conteudo" not in info(patch("nao tem", "z"))

# O que nunca passa.
os.symlink("/etc/passwd", d + "/atalho")
for r in (write("x" * (g.MAX + 1)), write("x", "/etc/x"), write("x", d + "/../x"), write("x", d + "/atalho"), write("x", "index.html"),
          g.guard("terminal", {}), g.guard("read_file", {"path": "/etc/passwd"}), g.guard("patch", {"mode": "patch"})):
    assert r["action"] == "block"


# Um "sim" vale por uma tarefa.
def w(call, s="S", t="T", p="a.html"):
    return g.guard("write_file", {"path": f"{d}/{p}", "content": "x"}, session_id=s, turn_id=t, tool_call_id=call)


def ask(r):
    return bool(r) and r["action"] == "approve"


def yes(call, choice="once"):
    g.answered(choice=choice, tool_call_id=call)


assert ask(w("c1"))
yes("c1")
assert w("c2") is None and w("c3", p="b.css") is None
assert w("c3", p="../b.css")["action"] == "block"
assert ask(w("c4", t="T2")) and ask(w("c5", s="S2"))  # outro pedido, outro agente
g.ended(session_id="S")
assert ask(w("c6"))  # a tarefa terminou
for choice in ("timeout", "cancelled", "session", "always", ""):
    yes("c6", choice)
    assert ask(w("c6")), choice
yes("c6", "deny")
assert w("c7")["action"] == "block" and ask(w("c8", t="T3"))  # o "nao" vale pela tarefa, e so por ela
yes("outro")
g.ended(session_id="S")
assert ask(w("l0"))
yes("l0")
assert [w(f"l{i}") for i in range(1, g.TASK_WRITES)] == [None] * (g.TASK_WRITES - 1) and ask(w("fim"))
g.ended(session_id="S")
g.TASK_SECONDS = -1
assert ask(w("m0"))
yes("m0")
assert ask(w("m1"))  # venceu
assert ask(w("")) and ask(w(""))  # sem identidade: pergunta sempre
print("guarda ok")
