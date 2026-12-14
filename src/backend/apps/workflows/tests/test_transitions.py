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


def test_pure_evaluator_and_visit_limit_shared_with_worker():
    from apps.workflows.transitions import advance, context_values, evaluate_transitions, visit_limit_reached

    transitions = [condition("score", ">=", 80, "publish"), {"when": None, "goto": "rewrite"}]
    steps = [
        {"position": 0, "key": "review", "transitions": transitions, "config": {}},
        {"position": 1, "key": "rewrite", "transitions": [], "config": {"max_visits": 2}},
        {"position": 2, "key": "publish", "transitions": [], "config": {}},
    ]
    context = {"visits": {}, "last_review": {"score": 62}}
    assert context_values(context, 1) == {
        "score": 62, "approved": None, "word_count": 0, "has_cover": False, "iteration": 1,
    }
    target, matched = evaluate_transitions(steps[0], context_values(context, 1))
    assert target == "rewrite" and matched is transitions[1]
    assert evaluate_transitions({"transitions": [transitions[0]]}, context_values(context, 1)) == (None, None)
    assert advance(steps[0], steps, context, 1) == ("rewrite", False)
    context["visits"]["rewrite"] = 2
    assert visit_limit_reached("rewrite", steps, context["visits"])
    assert advance(steps[0], steps, context, 1) == (None, True)
    context["last_review"]["score"] = 90
    assert advance(steps[0], steps, context, 1) == ("publish", False)
