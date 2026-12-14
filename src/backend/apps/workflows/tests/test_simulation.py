import pytest

from apps.articles.models import Article
from apps.workflows.models import Workflow, WorkflowRun, WorkflowStepRun
from apps.workflows.schemas import SimulationScenario
from apps.workflows.simulation import MAX_PATH, simulate

pytestmark = pytest.mark.django_db


def scenario(**data):
    return SimulationScenario(**data)


def step(key, kind, name=None, *, agent=None, config=None, transitions=None):
    return {
        "key": key, "name": name or key.capitalize(), "kind": kind, "agent_id": agent.pk if agent else None,
        "instructions": "", "config": config or {}, "transitions": transitions or [],
    }


def when(var, op, value, goto):
    return {"when": {"var": var, "op": op, "value": value}, "goto": goto}


def otherwise(goto):
    return {"when": None, "goto": goto}


@pytest.fixture
def agent(agent_factory):
    return agent_factory()


def review_flow(agent, *, max_visits=3, threshold=80):
    return [
        step("pesquisa", "research", agent=agent),
        step("rascunho", "draft", agent=agent),
        step("reescrita", "rewrite", "Reescrever", agent=agent, config={"max_visits": max_visits},
             transitions=[otherwise("revisao")]),
        step("revisao", "review", "Revisar", agent=agent, config={"threshold": threshold},
             transitions=[when("score", ">=", threshold, "publicar"), otherwise("reescrita")]),
        step("publicar", "publish", "Publicar"),
    ]


def keys(result):
    return [item["step_key"] for item in result["path"]]


def test_happy_path(agent):
    result = simulate(review_flow(agent), "new", scenario(review_scores=[90]))
    assert result["valid"] is True and result["problems"] == []
    assert result["outcome"] == "published"
    assert keys(result) == ["pesquisa", "rascunho", "reescrita", "revisao", "publicar"]
    review = result["path"][3]
    assert review["decision"] == "approved" and review["next"] == "publicar"
    assert review["reason"] == "nota 90 >= 80 → Publicar"
    assert review["vars"] == {"iteration": 1, "score": 90, "approved": True, "word_count": 1200, "has_cover": False}
    assert result["path"][-1]["next"] == "end"
    assert [item["index"] for item in result["path"]] == [0, 1, 2, 3, 4]
    assert "publicado" in result["summary"]


def test_review_loop_uses_scores_per_visit_and_repeats_last(agent):
    result = simulate(review_flow(agent), "new", scenario(review_scores=[62, 86]))
    assert keys(result) == [
        "pesquisa", "rascunho", "reescrita", "revisao", "reescrita", "revisao", "publicar",
    ]
    first, second = result["path"][3], result["path"][5]
    assert first["reason"] == "nota 62 < 80 → Reescrever" and first["decision"] == "rejected"
    assert second["visit"] == 2 and second["vars"]["iteration"] == 2 and second["decision"] == "approved"
    assert result["path"][4]["visit"] == 2
    assert result["outcome"] == "published"


def test_penalties_reduce_scores(agent):
    result = simulate(review_flow(agent, max_visits=1), "new", scenario(review_scores=[85], penalties=10))
    assert result["path"][3]["vars"]["score"] == 75
    assert result["path"][3]["next"] == "end"


def test_max_visits_ends_loop_in_review(agent):
    result = simulate(review_flow(agent, max_visits=2), "new", scenario(review_scores=[50]))
    assert keys(result) == ["pesquisa", "rascunho", "reescrita", "revisao", "reescrita", "revisao"]
    last = result["path"][-1]
    assert last["next"] == "end" and "limite de 2 visitas de «Reescrever» atingido" in last["reason"]
    assert last["reason"].startswith("nota 50 < 80 → Reescrever;")
    assert result["outcome"] == "review"
    assert any("limite de visitas da etapa «Reescrever»" in warning for warning in result["warnings"])


def test_loop_limit(agent):
    steps = [step("s0", "draft", agent=agent, config={"max_visits": 10})]
    steps += [step(f"s{i}", "rewrite", agent=agent, config={"max_visits": 10}) for i in range(1, 12)]
    steps[-1]["transitions"] = [otherwise("s0")]
    result = simulate(steps, "new", scenario())
    assert result["outcome"] == "loop_limit"
    assert len(result["path"]) == MAX_PATH
    assert "limite" in result["summary"]


def approval_flow(agent, *, on_timeout="review", max_visits=3):
    return [
        step("rascunho", "draft", agent=agent),
        step("aprovacao", "approval", "Aprovação", config={"on_timeout": on_timeout, "timeout_hours": 2},
             transitions=[when("approved", "==", True, "publicar"), when("approved", "==", False, "reescrita")]),
        step("reescrita", "rewrite", "Reescrever", agent=agent, config={"max_visits": max_visits},
             transitions=[otherwise("aprovacao")]),
        step("publicar", "publish", "Publicar"),
    ]


def test_approval_approve(agent):
    result = simulate(approval_flow(agent), "new", scenario(approvals=["approve"]))
    assert keys(result) == ["rascunho", "aprovacao", "publicar"]
    assert result["path"][1]["decision"] == "approve"
    assert result["path"][1]["reason"] == "aprovado sim == sim → Publicar"
    assert result["outcome"] == "published"


def test_approval_changes_then_approve(agent):
    result = simulate(approval_flow(agent), "new", scenario(approvals=["changes", "approve"]))
    assert keys(result) == ["rascunho", "aprovacao", "reescrita", "aprovacao", "publicar"]
    assert result["path"][1]["next"] == "reescrita"
    assert result["path"][1]["vars"]["approved"] is False and "score" not in result["path"][1]["vars"]
    assert result["path"][3]["visit"] == 2


def test_approval_reject_ends_as_draft(agent):
    result = simulate(approval_flow(agent), "new", scenario(approvals=["reject"]))
    assert keys(result) == ["rascunho", "aprovacao"]
    assert result["outcome"] == "draft" and result["path"][1]["next"] == "end"
    assert result["path"][1]["decision"] == "reject"


def test_approval_timeout_review_and_approve(agent):
    review = simulate(approval_flow(agent, on_timeout="review"), "new", scenario(approvals=["timeout"]))
    assert review["outcome"] == "review" and keys(review) == ["rascunho", "aprovacao"]
    approved = simulate(approval_flow(agent, on_timeout="approve"), "new", scenario(approvals=["timeout"]))
    assert approved["outcome"] == "published" and approved["path"][1]["decision"] == "timeout"


def test_approval_changes_forever_hits_max_visits(agent):
    result = simulate(approval_flow(agent, max_visits=1), "new", scenario(approvals=["changes"]))
    assert [item["next"] for item in result["path"][1:]] == ["reescrita", "aprovacao", "end"]
    assert result["outcome"] == "review"


def test_cover_flag_and_conditions(agent):
    steps = [
        step("rascunho", "draft", agent=agent, config={"target_words": 800}),
        step("capa", "image", "Capa", transitions=[
            when("has_cover", "==", True, "publicar"), otherwise("rascunho"),
        ]),
        step("publicar", "publish", "Publicar", config={"status": "review"}),
    ]
    steps[0]["config"]["max_visits"] = 2
    ok = simulate(steps, "new", scenario(has_cover=True))
    assert keys(ok) == ["rascunho", "capa", "publicar"]
    assert ok["path"][1]["vars"]["has_cover"] is True and ok["path"][1]["vars"]["word_count"] == 800
    assert ok["outcome"] == "review"
    missing = simulate(steps, "new", scenario(has_cover=False))
    assert missing["path"][1]["reason"].startswith("capa não gerada; capa não != sim")
    assert missing["path"][1]["next"] == "rascunho"


def test_refresh_publish_draft_goes_to_review(agent):
    steps = [step("rascunho", "draft", agent=agent), step("publicar", "publish", config={"status": "draft"})]
    assert simulate(steps, "refresh", scenario())["outcome"] == "review"
    assert simulate(steps, "new", scenario())["outcome"] == "draft"


def test_flow_without_publish_ends_in_review(agent):
    result = simulate([step("rascunho", "draft", agent=agent)], "new", scenario())
    assert result["outcome"] == "review"
    assert "O fluxo não tem etapa de publicação: o artigo ficará em revisão." in result["warnings"]
    assert result["path"][0]["next"] == "end"


def test_step_needing_article_before_draft(agent):
    steps = [step("revisao", "review", agent=agent), step("rascunho", "draft", agent=agent)]
    result = simulate(steps, "new", scenario())
    assert result["outcome"] == "draft" and len(result["path"]) == 1
    assert any("exige um artigo" in warning for warning in result["warnings"])


def test_unsaved_flow_with_problems(agent):
    steps = [step("rascunho", "draft"), step("aprovacao", "approval", agent=agent), step("publicar", "publish")]
    result = simulate(steps, "new", scenario())
    assert result["valid"] is False
    assert {(item["code"], item["step_key"]) for item in result["problems"]} == {
        ("step_agent_required", "rascunho"), ("step_agent_not_allowed", "aprovacao"),
    }
    assert result["path"] and any("precisa de um agente" in warning for warning in result["warnings"])


def test_unknown_agent_is_a_problem(agent):
    steps = [step("rascunho", "draft", agent=agent), step("publicar", "publish")]
    steps[0]["agent_id"] = 999999
    result = simulate(steps, "new", scenario())
    assert [item["code"] for item in result["problems"]] == ["step_agent_not_found"]


def test_structural_problems_skip_simulation(agent):
    bad_target = [step("rascunho", "draft", agent=agent, transitions=[otherwise("nao_existe")])]
    result = simulate(bad_target, "new", scenario())
    assert result["valid"] is False and result["path"] == []
    assert result["problems"][0]["code"] == "transition_target_invalid"
    assert result["problems"][0]["step_key"] == "rascunho"
    empty = simulate([], "new", scenario())
    assert empty["problems"][0]["code"] == "workflow_needs_steps" and empty["problems"][0]["step_key"] is None


def test_warnings_unreachable_and_missing_keys(agent_factory, staff):
    from apps.credentials.models import ProviderCredential

    agent = agent_factory(with_credential=False)
    steps = [
        step("rascunho", "draft", agent=agent, transitions=[otherwise("publicar")]),
        step("capa", "image", "Gerar capa"),
        step("publicar", "publish", "Publicar"),
    ]
    assert not ProviderCredential.objects.exists()
    result = simulate(steps, "new", scenario())
    assert "A etapa «Gerar capa» nunca é alcançada pelas transições." in result["warnings"]
    assert any(
        warning.startswith("O provedor Anthropic (Claude) não tem chave cadastrada") and "«Rascunho»" in warning
        for warning in result["warnings"]
    )
    assert "A etapa de capa «Gerar capa» precisa da chave da OpenAI, que não está cadastrada." in result["warnings"]


def test_no_warnings_when_keys_present(agent, credential_factory, staff):
    credential_factory(staff, "openai")
    steps = [step("rascunho", "draft", agent=agent), step("capa", "image"), step("publicar", "publish")]
    assert simulate(steps, "new", scenario())["warnings"] == []


def test_simulation_writes_nothing_and_calls_no_runner(agent, monkeypatch, django_assert_num_queries):
    def forbidden(*args, **kwargs):
        raise AssertionError("simulation must not run steps")

    monkeypatch.setattr("apps.workflows.runner.get_runner", forbidden)
    monkeypatch.setattr("apps.workflows.worker.execute_step", forbidden)
    monkeypatch.setattr("apps.workflows.worker._run_step", forbidden)
    before = (Article.objects.count(), WorkflowRun.objects.count(), WorkflowStepRun.objects.count(),
              Workflow.objects.count())
    simulate(review_flow(agent), "new", scenario(review_scores=[62, 86]))
    after = (Article.objects.count(), WorkflowRun.objects.count(), WorkflowStepRun.objects.count(),
             Workflow.objects.count())
    assert before == after == (0, 0, 0, 0)
