"""Testes unitários dos schemas de agentes e jobs (sem banco)."""

from datetime import timedelta

import pytest
from django.utils import timezone
from pydantic import ValidationError

from apps.agents.schemas import MAX_TOPICS, AgentIn, AgentPatch, JobFilters, JobIn


def agent_in(**kw) -> AgentIn:
    return AgentIn(**{"name": "Redator", "instructions": "Escreva bem.", **kw})


class TestAgentIn:
    def test_defaults(self):
        data = agent_in()
        assert (data.provider, data.model) == ("anthropic", "claude-opus-5-5")
        assert data.effort == "high"
        assert data.publish_mode == "review"
        assert data.use_web_search is True
        assert data.cron_expression == ""
        assert data.target_words == 1200
        assert data.language == "pt-BR"

    def test_normalizes_text_fields(self):
        data = agent_in(name="  Redator   Python ", instructions="\n  seja claro \n", description=" d ")
        assert (data.name, data.instructions, data.description) == ("Redator Python", "seja claro", "d")

    @pytest.mark.parametrize("field", ["name", "instructions"])
    def test_blank_required_text(self, field):
        with pytest.raises(ValidationError, match="cannot be blank"):
            agent_in(**{field: "   "})

    def test_topics_and_tags_are_deduplicated(self):
        data = agent_in(topics=[" Django ", "django", "", "IA  generativa"], default_tags=["A", "a"])
        assert data.topics == ["Django", "IA generativa"]
        assert data.default_tags == ["A"]

    def test_topics_limit(self):
        with pytest.raises(ValidationError, match=f"at most {MAX_TOPICS} topics"):
            agent_in(topics=[f"t{i}" for i in range(MAX_TOPICS + 1)])

    @pytest.mark.parametrize("words", [299, 5001])
    def test_target_words_bounds(self, words):
        with pytest.raises(ValidationError):
            agent_in(target_words=words)

    def test_openai_default_model(self):
        assert agent_in(provider="openai").model == "gpt-5.4"

    @pytest.mark.parametrize(
        ("provider", "model"),
        [("anthropic", "claude-sonnet-5-5"), ("anthropic", "claude-futuro-9"), ("openai", "gpt-5.4-mini"), ("openai", "o4-mini")],
    )
    def test_model_ids_are_free_but_shaped(self, provider, model):
        assert agent_in(provider=provider, model=f" {model} ").model == model

    @pytest.mark.parametrize(
        ("provider", "model"),
        [("anthropic", "gpt-5.4"), ("openai", "claude-opus-5-5"), ("openai", "GPT 5"), ("anthropic", "claude_opus")],
    )
    def test_model_must_match_provider(self, provider, model):
        with pytest.raises(ValidationError, match="is not a valid"):
            agent_in(provider=provider, model=model)

    @pytest.mark.parametrize(("field", "value"), [("provider", "google"), ("effort", "max"), ("publish_mode", "x")])
    def test_enums(self, field, value):
        with pytest.raises(ValidationError):
            agent_in(**{field: value})

    def test_cron_is_normalized(self):
        assert agent_in(cron_expression="  0   9 * * 1-5 ", topics=["x"]).cron_expression == "0 9 * * 1-5"

    def test_invalid_cron(self):
        with pytest.raises(ValidationError, match="invalid cron"):
            agent_in(cron_expression="todo dia", topics=["x"])

    def test_cron_more_than_hourly_is_rejected(self):
        with pytest.raises(ValidationError, match="more than once per hour"):
            agent_in(cron_expression="*/30 * * * *", topics=["x"])

    def test_recurring_agent_needs_topics(self):
        with pytest.raises(ValidationError, match="need at least one topic"):
            agent_in(cron_expression="0 9 * * *")


class TestAgentPatch:
    def test_requires_a_field(self):
        with pytest.raises(ValidationError, match="at least one field"):
            AgentPatch()

    @pytest.mark.parametrize("field", ["name", "instructions", "topics", "provider", "model", "is_active", "cron_expression"])
    def test_non_nullable(self, field):
        with pytest.raises(ValidationError, match=f"{field} cannot be null"):
            AgentPatch(**{field: None})

    @pytest.mark.parametrize("field", ["name", "instructions"])
    def test_blank_text_is_rejected(self, field):
        with pytest.raises(ValidationError, match=f"{field} cannot be blank"):
            AgentPatch(**{field: "   "})

    def test_normalizes_sent_fields(self):
        data = AgentPatch(description=" d ", topics=["A", "a"], default_tags=[" X ", "x"])
        assert data.model_dump(exclude_unset=True) == {"description": "d", "topics": ["A"], "default_tags": ["X"]}

    def test_blank_model(self):
        with pytest.raises(ValidationError, match="model cannot be blank"):
            AgentPatch(model="  ")

    def test_category_can_be_cleared(self):
        assert AgentPatch(category_id=None).model_dump(exclude_unset=True) == {"category_id": None}

    def test_only_sent_fields_are_dumped(self):
        assert AgentPatch(name=" Novo ").model_dump(exclude_unset=True) == {"name": "Novo"}

    def test_cron_can_be_removed_with_empty_string(self):
        assert AgentPatch(cron_expression="  ").model_dump(exclude_unset=True) == {"cron_expression": ""}

    def test_invalid_cron(self):
        with pytest.raises(ValidationError):
            AgentPatch(cron_expression="* * * * *")


class TestJobIn:
    def test_run_now_defaults(self):
        data = JobIn()
        assert (data.topic, data.scheduled_for, data.publish_at) == ("", None, None)

    def test_topic_is_normalized(self):
        assert JobIn(topic="  Novidades   do Django 6 ").topic == "Novidades do Django 6"

    def test_naive_datetime_becomes_aware(self):
        naive = (timezone.localtime() + timedelta(days=1)).replace(tzinfo=None)
        assert timezone.is_aware(JobIn(scheduled_for=naive).scheduled_for)

    def test_scheduled_for_in_the_past(self):
        with pytest.raises(ValidationError, match="cannot be in the past"):
            JobIn(scheduled_for=timezone.now() - timedelta(hours=1))

    def test_publish_at_must_be_after_scheduled_for(self):
        when = timezone.now() + timedelta(days=1)
        JobIn(scheduled_for=when, publish_at=when + timedelta(hours=1))
        with pytest.raises(ValidationError, match="publish_at must be after"):
            JobIn(scheduled_for=when, publish_at=when - timedelta(hours=1))

    def test_publish_at_in_the_past_when_running_now(self):
        with pytest.raises(ValidationError, match="publish_at must be after"):
            JobIn(publish_at=timezone.now() - timedelta(minutes=1))


def test_job_filters():
    assert JobFilters().model_dump() == {"status": None, "agent_id": None}
    with pytest.raises(ValidationError):
        JobFilters(status="done")
