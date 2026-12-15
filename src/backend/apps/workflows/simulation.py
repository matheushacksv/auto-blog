"""Simulação de fluxos sem custo: percorre os passos com um cenário, sem LLM e sem gravar nada.

Usa as mesmas funções puras de `transitions` que o worker (`advance`, `evaluate_transitions`), então as
regras de transição e de max_visits não são duplicadas. Só lê agentes e credenciais.
"""

from apps.agents.models import WritingAgent
from apps.credentials.models import Provider, ProviderCredential
from apps.workflows import catalog
from apps.workflows.models import StepKind
from apps.workflows.services import _validate_steps, step_problems
from apps.workflows.transitions import advance, context_values, evaluate_transitions
from core.exceptions import InvalidData

MAX_PATH = 100
DEFAULT_WORDS = 1200
DEFAULT_THRESHOLD = 80
DEFAULT_MAX_VISITS = 3

_INVERSE = {">=": "<", ">": "<=", "<=": ">", "<": ">=", "==": "!=", "!=": "=="}
_VAR_LABELS = {
    "score": "nota", "approved": "aprovado", "word_count": "palavras", "has_cover": "capa", "iteration": "visita",
}
_OUTCOME_TEXT = {
    "published": "O artigo seria publicado",
    "scheduled": "O artigo seria agendado",
    "review": "O artigo ficaria em revisão",
    "draft": "O fluxo terminaria sem artigo publicado (rascunho)",
    "nothing_to_refresh": "Não haveria artigo para atualizar",
    "loop_limit": f"A simulação atingiu o limite de {MAX_PATH} passos",
}


def _fmt(value):
    if isinstance(value, bool):
        return "sim" if value else "não"
    return str(value)


def _describe_condition(condition, values, *, negate):
    variable = condition["var"]
    actual = values[variable]
    label = _VAR_LABELS[variable]
    if actual is None:
        return f"sem {label}"
    op = _INVERSE[condition["op"]] if negate else condition["op"]
    return f"{label} {_fmt(actual)} {op} {_fmt(condition['value'])}"


def _explain(step, values, target_name):
    """Motivo em pt-BR da transição escolhida: a condição que casou, ou as que falharam antes do fallback."""
    target, matched = evaluate_transitions(step, values)
    parts = []
    for transition in step["transitions"]:
        if transition is matched:
            break
        parts.append(_describe_condition(transition["when"], values, negate=True))
    if matched is not None and matched["when"] is not None:
        parts = [_describe_condition(matched["when"], values, negate=False)]
    if not parts:
        parts = ["segue a ordem do fluxo" if target is None else "sem condição"]
    return f"{'; '.join(parts)} → {target_name}"


def _reachable(steps):
    by_key = {step["key"]: step for step in steps}
    seen, stack = set(), [steps[0]["key"]]
    while stack:
        key = stack.pop()
        if key in seen:
            continue
        seen.add(key)
        step = by_key[key]
        stack.extend(t["goto"] for t in step["transitions"] if t["goto"] != "end")
        if not any(t["when"] is None for t in step["transitions"]) and step["position"] + 1 < len(steps):
            stack.append(steps[step["position"] + 1]["key"])
    return seen


def _invalid(problems):
    return {
        "valid": False, "problems": problems, "path": [], "outcome": "draft",
        "summary": "O fluxo tem problemas de configuração e não pôde ser simulado.", "warnings": [],
    }


def _structural_problem(exc, steps):
    step_key = None
    parts = (exc.field or "").split(".")
    if len(parts) > 1 and parts[0] == "steps" and parts[1].isdigit() and int(parts[1]) < len(steps):
        step_key = steps[int(parts[1])]["key"] or None
    return {"code": exc.code or "invalid_workflow", "step_key": step_key, "message": str(exc.detail)}


def _execute(step, state, scenario, agent):
    """Efeito de uma etapa sobre o estado simulado. Devolve (decisão, desfecho final ou None, nota)."""
    kind, config, context = step["kind"], step["config"], state["context"]
    if kind == StepKind.DRAFT:
        words = config.get("target_words") or (agent.target_words if agent else DEFAULT_WORDS)
        context["article"] = {"content": " ".join(["palavra"] * words)}
        return None, None, ""
    if kind == StepKind.IMAGE:
        if scenario.has_cover:
            context["cover_image_url"] = "simulado"
            return None, None, ""
        return None, None, "capa não gerada"
    if kind == StepKind.REVIEW:
        scores = scenario.review_scores or [85]
        raw = scores[min(state["counts"].get(kind, 0), len(scores) - 1)]
        score = max(0, raw - scenario.penalties)
        approved = score >= config.get("threshold", DEFAULT_THRESHOLD)
        context["last_review"] = {"score": score, "approved": approved}
        return ("approved" if approved else "rejected"), None, ""
    if kind == StepKind.APPROVAL:
        decisions = scenario.approvals or ["approve"]
        decision = decisions[min(state["counts"].get(kind, 0), len(decisions) - 1)]
        if decision == "timeout":
            decision_effective = "approve" if config.get("on_timeout", "review") == "approve" else "timeout_review"
        else:
            decision_effective = decision
        if decision_effective == "reject":
            return decision, "draft", ""
        if decision_effective == "timeout_review":
            return decision, "review", ""
        if decision_effective == "approve":
            previous = context.get("last_review") or {}
            context["last_review"] = {"approved": True, "score": previous.get("score")}
        else:
            context["last_review"] = {"approved": False}
        return decision, None, ""
    return None, None, ""


def _publish_outcome(step, mode):
    status = step["config"].get("status", "published")
    if mode == "refresh" and status != "published":
        return "review"
    return status


def _path_vars(context, iteration):
    values = context_values(context, iteration)
    result = {"iteration": iteration}
    if values["score"] is not None:
        result["score"] = values["score"]
    if values["approved"] is not None:
        result["approved"] = values["approved"]
    if context.get("article"):
        result["word_count"] = values["word_count"]
        result["has_cover"] = values["has_cover"]
    return result


def _walk(steps, mode, scenario, agents):
    by_key = {step["key"]: step for step in steps}
    state = {"context": {"visits": {}}, "counts": {}}
    context = state["context"]
    path, limit_steps, outcome, current = [], [], None, steps[0]["key"]
    warnings = []

    while outcome is None:
        if len(path) >= MAX_PATH:
            outcome = "loop_limit"
            break
        step = by_key[current]
        kind = step["kind"]
        iteration = context["visits"].get(current, 0) + 1
        item = {
            "index": len(path), "step_key": current, "step_name": step["name"], "kind": kind, "visit": iteration,
            "decision": None, "next": "end", "reason": "", "vars": {},
        }
        path.append(item)
        if catalog.KINDS[kind][2] and not context.get("article"):
            item["vars"] = _path_vars(context, iteration)
            item["reason"] = "a etapa exige um artigo, mas nenhuma etapa anterior gerou um → fim do fluxo"
            warnings.append(f"A etapa «{step['name']}» exige um artigo, mas nenhuma etapa anterior o gera.")
            outcome = "draft"
            break

        agent = agents.get(step["agent_id"])
        if kind == StepKind.PUBLISH:
            item["vars"] = _path_vars(context, iteration)
            item["reason"] = "etapa de publicação → fim do fluxo"
            outcome = _publish_outcome(step, mode)
            break
        decision, finished, note = _execute(step, state, scenario, agent)
        state["counts"][kind] = state["counts"].get(kind, 0) + 1
        context["visits"][current] = iteration
        item["decision"] = decision
        item["vars"] = _path_vars(context, iteration)
        if finished is not None:
            labels = {"draft": "rejeitado: o artigo fica como rascunho", "review": "prazo expirado: vai para revisão"}
            item["reason"] = f"{labels[finished]} → fim do fluxo"
            outcome = finished
            break

        target, limit_reached = advance(step, steps, context, iteration)
        values = context_values(context, iteration)
        target_name = by_key[target]["name"] if target and not limit_reached else "fim do fluxo"
        if limit_reached:
            natural, _ = evaluate_transitions(step, values)
            natural = natural if natural not in (None, "end") else steps[step["position"] + 1]["key"]
            destination = by_key[natural]
            limit = destination["config"].get("max_visits", DEFAULT_MAX_VISITS)
            item["reason"] = (
                f"{_explain(step, values, destination['name'])}; limite de {limit} visitas de "
                f"«{destination['name']}» atingido → fim do fluxo"
            )
            limit_steps.append(destination["name"])
        else:
            item["reason"] = _explain(step, values, target_name)
        if note:
            item["reason"] = f"{note}; {item['reason']}"
        item["next"] = target if target and not limit_reached else "end"
        if target is None or limit_reached:
            outcome = "review" if context.get("article") else "draft"
            break
        current = target

    return path, outcome, limit_steps, warnings, state


def _warnings(steps, agents, mode, limit_steps):
    warnings = []
    reachable = _reachable(steps)
    warnings.extend(
        f"A etapa «{step['name']}» nunca é alcançada pelas transições." for step in steps
        if step["key"] not in reachable
    )
    for step in steps:
        if catalog.KINDS[step["kind"]][1] and step["agent_id"] is None:
            warnings.append(f"A etapa «{step['name']}» precisa de um agente, mas nenhum foi escolhido.")
    available = set(ProviderCredential.objects.values_list("provider", flat=True))
    for step in steps:
        agent = agents.get(step["agent_id"])
        if agent is not None and agent.provider not in available:
            warnings.append(
                f"O provedor {Provider(agent.provider).label} não tem chave cadastrada "
                f"(usado pela etapa «{step['name']}»)."
            )
        if step["kind"] == StepKind.IMAGE and Provider.OPENAI not in available:
            warnings.append(f"A etapa de capa «{step['name']}» precisa da chave da OpenAI, que não está cadastrada.")
    warnings.extend(
        f"O fluxo só termina pelo limite de visitas da etapa «{name}»." for name in dict.fromkeys(limit_steps)
    )
    if not any(step["kind"] == StepKind.PUBLISH for step in steps):
        warnings.append("O fluxo não tem etapa de publicação: o artigo ficará em revisão.")
    return warnings


def simulate(steps, mode, scenario, *, default_review_visits=DEFAULT_MAX_VISITS):
    """Simula `steps` (dicts no formato do editor) com `scenario`. Não grava nada e não chama LLM."""
    steps = [
        {
            "key": step["key"], "name": step["name"], "kind": step["kind"], "agent_id": step.get("agent_id"),
            "config": step.get("config"), "transitions": step.get("transitions"), "position": index,
        }
        for index, step in enumerate(steps)
    ]
    try:
        _validate_steps(steps, check_agents=False)
    except InvalidData as exc:
        return _invalid([_structural_problem(exc, steps)])

    for step in steps:
        if step["kind"] == StepKind.REVIEW:
            step["config"] = {"max_visits": default_review_visits, **step["config"]}

    agents = WritingAgent.objects.in_bulk({step["agent_id"] for step in steps if step["agent_id"] is not None})
    problems = step_problems(steps)
    problems.extend(
        {"code": "step_agent_not_found", "step_key": step["key"], "message": "O agente da etapa não existe."}
        for step in steps if step["agent_id"] is not None and step["agent_id"] not in agents
    )

    path, outcome, limit_steps, extra, _ = _walk(steps, mode, scenario, agents)
    warnings = [*_warnings(steps, agents, mode, limit_steps), *extra]
    summary = f"{_OUTCOME_TEXT[outcome]} após {len(path)} passo{'s' if len(path) != 1 else ''}."
    return {
        "valid": not problems, "problems": problems, "path": path, "outcome": outcome,
        "summary": summary, "warnings": warnings,
    }
