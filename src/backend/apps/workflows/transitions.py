import math
import operator

from core.exceptions import InvalidData

OPERATORS = {
    ">=": operator.ge, ">": operator.gt, "<=": operator.le, "<": operator.lt,
    "==": operator.eq, "!=": operator.ne,
}
BOOL_VARS = {"approved", "has_cover"}
NUMERIC_VARS = {"score", "word_count", "iteration"}


def validate_transitions(transitions, keys: set[str], field: str) -> None:
    invalid_condition = InvalidData("invalid transition condition", code="transition_condition_invalid", field=field)
    if not isinstance(transitions, list):
        raise invalid_condition
    for item in transitions:
        if not isinstance(item, dict) or set(item) != {"when", "goto"}:
            raise invalid_condition
        target = item["goto"]
        if not isinstance(target, str) or target not in keys | {"end"}:
            raise InvalidData("transition target does not exist", code="transition_target_invalid", field=field)
        condition = item["when"]
        if condition is None:
            continue
        if not isinstance(condition, dict) or set(condition) != {"var", "op", "value"}:
            raise invalid_condition
        variable, op, value = (condition[key] for key in ("var", "op", "value"))
        if not isinstance(variable, str) or not isinstance(op, str) or op not in OPERATORS:
            raise invalid_condition
        if variable in BOOL_VARS and type(value) is bool and op in {"==", "!="}:
            continue
        if variable in NUMERIC_VARS and (type(value) is int or type(value) is float and math.isfinite(value)):
            continue
        raise invalid_condition


def context_values(context, iteration) -> dict:
    """Variáveis que as condições das transições enxergam, a partir do contexto do run."""
    article = context.get("article", {})
    review = context.get("last_review", {})
    return {
        "score": review.get("score"),
        "approved": review.get("approved"),
        "word_count": len(article["content"].split()) if article else 0,
        "has_cover": bool(context.get("cover_image_url")),
        "iteration": iteration,
    }


def evaluate_transitions(step, values):
    """Primeira transição que casa com `values`. Devolve (alvo, transição) ou (None, None) sem casamento.

    O alvo é a chave da etapa ou "end". Função pura: sem banco, sem relógio.
    """
    for transition in step["transitions"]:
        condition = transition["when"]
        if condition is None:
            return transition["goto"], transition
        actual = values[condition["var"]]
        if actual is not None and OPERATORS[condition["op"]](actual, condition["value"]):
            return transition["goto"], transition
    return None, None


def next_step(step, steps, context, iteration):
    target, _ = evaluate_transitions(step, context_values(context, iteration))
    if target is not None:
        return None if target == "end" else target
    following = step["position"] + 1
    return steps[following]["key"] if following < len(steps) else None


def visit_limit_reached(target, steps, visits) -> bool:
    """Regra de max_visits: a etapa alvo já foi visitada o máximo de vezes permitido."""
    destination = next(item for item in steps if item["key"] == target)
    return visits.get(target, 0) >= destination["config"].get("max_visits", 3)


def advance(step, steps, context, iteration):
    """Próxima etapa já respeitando max_visits. Devolve (chave ou None, limite_atingido)."""
    target = next_step(step, steps, context, iteration)
    if target is not None and visit_limit_reached(target, steps, context["visits"]):
        return None, True
    return target, False
