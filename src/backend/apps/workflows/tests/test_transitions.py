import pytest

from apps.workflows.transitions import next_step, validate_transitions
from core.exceptions import InvalidData


def condition(var, op, value, target):
    return {"when": {"var": var, "op": op, "value": value}, "goto": target}


def test_first_match_and_fallback_respect_all_context_variables():
    transitions = [
        condition("score", ">=", 80, "score"),
        condition("approved", "==", True, "approved"),
        condition("has_cover", "==", True, "image"),
        condition("word_count", ">=", 2, "words"),
        condition("iteration", ">", 1, "loop"),
    ]
    steps = [{"position": 0, "key": "source", "transitions": transitions}, {"key": "fallback"}]
    validate_transitions(transitions, {"score", "approved", "image", "words", "loop"}, "steps.0.transitions")
    context = {"article": {"content": "dois termos"}, "cover_image_url": "cover", "last_review": {"score": 80}}
    assert next_step(steps[0], steps, context, 1) == "score"
    context["last_review"] = {"approved": True}
    assert next_step(steps[0], steps, context, 1) == "approved"
    del context["last_review"]
    assert next_step(steps[0], steps, context, 1) == "image"
    del context["cover_image_url"]
    assert next_step(steps[0], steps, context, 1) == "words"
    del context["article"]
    assert next_step(steps[0], steps, context, 2) == "loop"
    assert next_step(steps[0], steps, context, 1) == "fallback"
    transitions.append({"when": None, "goto": "end"})
    assert next_step(steps[0], steps, context, 1) is None


@pytest.mark.parametrize(("var", "op", "value"), [
    ("approved", ">=", True), ("score", "==", True), ("iteration", "<", "2"),
    ("unknown", "==", 1), ("word_count", "in", 2), ("has_cover", "==", 1),
])
def test_rejects_incompatible_conditions(var, op, value):
    with pytest.raises(InvalidData) as exc:
        validate_transitions([condition(var, op, value, "end")], set(), "steps.0.transitions")
    assert exc.value.code == "transition_condition_invalid"
