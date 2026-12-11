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


def next_step(step, steps, context, iteration):
    article = context.get("article", {})
    values = {
        "score": context.get("last_review", {}).get("score"),
        "approved": context.get("last_review", {}).get("approved"),
        "word_count": len(article["content"].split()) if article else 0,
        "has_cover": bool(context.get("cover_image_url")),
        "iteration": iteration,
    }
    for transition in step["transitions"]:
        condition = transition["when"]
        if condition is None:
            return None if transition["goto"] == "end" else transition["goto"]
        actual = values[condition["var"]]
        if actual is not None and OPERATORS[condition["op"]](actual, condition["value"]):
            return None if transition["goto"] == "end" else transition["goto"]
    following = step["position"] + 1
    return steps[following]["key"] if following < len(steps) else None
