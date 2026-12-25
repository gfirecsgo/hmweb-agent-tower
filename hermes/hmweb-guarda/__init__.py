"""HMWEB: o agente so le e escreve na pasta HMWEB_PASTA_PROJETO, e escrever pede aprovacao humana.

Uma aprovacao vale pela tarefa em andamento (um turno do agente) e so para essa pasta. Fica so na memoria:
uma nova mensagem, outro agente, o fim, a falha ou a parada da tarefa exigem uma nova aprovacao."""
import difflib
import hashlib
import json
import logging
import os
import threading
import time

FREE = {"memory", "tool_search", "tool_describe", "tool_call", "deskrpg_ask_user"}
READ = {"read_file", "search_files"}
WRITE = {"write_file", "patch"}
MARK = "HMWEB-GRAVACAO "
MAX = 100_000
TASK_WRITES = 30  # gravacoes por aprovacao: um agente em loop volta a pedir
TASK_SECONDS = 30 * 60

log = logging.getLogger("hmweb-guarda")
_lock = threading.Lock()  # o Hermes ja faz uma pergunta de cada vez; isto so protege os registros abaixo
_asked = {}  # tool_call_id -> (session_id, turn_id, pasta)
_granted = {}  # (session_id, turn_id, pasta) -> [gravacoes que restam, validade]
_denied = set()  # (session_id, turn_id, pasta)


def _root():
    # Mesma pasta que o proprio Hermes usa para barrar escritas.
    value = os.environ.get("HERMES_WRITE_SAFE_ROOT", "")
    return os.path.normcase(os.path.realpath(value)) if value and os.pathsep not in value else ""


def _inside(path, root):
    if not isinstance(path, str) or not os.path.isabs(path) or path.startswith(("\\\\", "//")):
        return False
    target = os.path.normcase(os.path.realpath(path))
    return target == root or target.startswith(root.rstrip(os.sep) + os.sep)


def _block(text):
    return {"action": "block", "message": text}


def _read(path):
    """(tamanho em bytes, texto). Tamanho None: o arquivo nao existe. Texto None: grande demais ou nao e texto."""
    if not os.path.lexists(path):
        return None, None
    try:
        size = os.path.getsize(path)
        if size > 4 * MAX:
            return size, None
        with open(path, encoding="utf-8", newline="") as f:
            return size, f.read()
    except (OSError, UnicodeDecodeError):
        return -1, None


def _allowed(task, call):
    """True se a tarefa ja foi aprovada; cada gravacao conta. Senao, `call` passa a ser o pedido da tarefa."""
    with _lock:
        if _use(task):
            return True
        _asked[call] = task
        return False


def _use(task):
    grant = _granted.get(task)
    if not grant:
        return False
    if grant[0] <= 0 or time.monotonic() > grant[1]:
        del _granted[task]
        return False
    grant[0] -= 1
    return True


def answered(choice="", tool_call_id="", **_):
    """A resposta da pessoa. So "once" libera a tarefa; um "nao" tambem vale por ela inteira, sem perguntar de novo."""
    with _lock:
        task = _asked.pop(tool_call_id, None)
        if task and choice == "once":
            _granted[task] = [TASK_WRITES - 1, time.monotonic() + TASK_SECONDS]
        elif task and choice == "deny":
            _denied.add(task)
    if task:
        log.info("aprovacao da tarefa %s em %s: %s", task[1], task[2], choice)


def ended(session_id="", **_):
    """O turno terminou, falhou ou foi parado: a aprovacao acaba."""
    with _lock:
        for book in (_asked, _granted):
            for key in [k for k, v in book.items() if (v if book is _asked else k)[0] == session_id]:
                del book[key]
        _denied.difference_update([k for k in _denied if k[0] == session_id])


def _ask(tool, path, root, args):
    """O pedido de aprovacao. O escritorio le o JSON depois de MARK e mostra o resumo; nada e cortado aqui."""
    size, before = _read(path)
    info = {"v": 1, "arquivo": os.path.realpath(path), "pasta": root, "antes": size, "vale": "tarefa"}
    if tool == "write_file":
        after = args.get("content")
        if not isinstance(after, str):
            return _block("Falta o conteudo do arquivo.")
        info["acao"] = "novo" if size is None else "substitui"
    else:
        old, new = args.get("old_string"), args.get("new_string")
        if not isinstance(old, str) or not isinstance(new, str) or not old:
            return _block("patch precisa de old_string e new_string.")
        every = bool(args.get("replace_all"))
        info.update(acao="corrige", de=old, para=new, todas=every)
        # O Hermes aceita trechos parecidos; a pagina resultante so e mostrada quando o trecho bate exatamente.
        found = before.count(old) if before is not None else 0
        after = before.replace(old, new) if found == 1 or (found and every) else None
    if after is not None:
        info["conteudo"] = after
        info["sha256"] = hashlib.sha256(after.encode("utf-8", "surrogatepass")).hexdigest()
        if before is not None:
            diff = [d[0] for d in difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0)][2:]
            info["linhas"] = [diff.count("+"), diff.count("-")]
    if sum(len(v) for v in info.values() if isinstance(v, str)) > MAX:
        return _block(f"Gravacao grande demais para ser conferida por uma pessoa (limite de {MAX} caracteres). Divida em arquivos menores.")
    return {"action": "approve", "message": MARK + json.dumps(info),
            "rule_key": f"hmweb-gravar:{path}"}


def guard(tool_name="", args=None, session_id="", turn_id="", tool_call_id="", **_):
    if tool_name in FREE:
        return None
    if tool_name not in READ | WRITE:
        return _block(f"Ferramenta nao liberada para este funcionario: {tool_name}.")
    root, args = _root(), args or {}
    if not root:
        return _block("HERMES_WRITE_SAFE_ROOT nao esta definida com uma unica pasta: arquivos bloqueados.")
    if tool_name == "patch" and args.get("mode") == "patch":
        return _block("Use write_file, ou patch com mode=replace e path completo.")
    path = args.get("path")
    if not _inside(path, root):
        return _block(f"So e permitido usar caminhos completos dentro de {root}.")
    if tool_name in WRITE:
        asked = _ask(tool_name, path, root, args)
        if asked["action"] == "block":
            return asked
        task = (session_id, turn_id, root)
        if task in _denied:
            return _block("A gravacao foi negada nesta tarefa. Nao tente de novo: diga o que faltou e espere um novo pedido.")
        if all((session_id, turn_id, tool_call_id)) and _allowed(task, tool_call_id):
            log.info("gravacao liberada pela aprovacao da tarefa %s: %s %s", turn_id, tool_name, path)
            return None
        return asked
    return None


def register(ctx):
    ctx.register_hook("pre_tool_call", guard)
    ctx.register_hook("post_approval_response", answered)
    ctx.register_hook("on_session_end", ended)
