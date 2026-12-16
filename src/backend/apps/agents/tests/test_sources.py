import pytest

from apps.agents.models import SourceRule
from apps.agents.schemas import normalize_domain
from apps.agents.sources import filter_sources, find_blocked_mentions, source_block
from apps.agents.writer import web_search_tool
from core.exceptions import ServiceError

RULE = SourceRule(name="MKT4EDU", domains=["mkt4edu.com"], aliases=["MKT 4 EDU"])


def test_domain():
    assert normalize_domain(" HTTPS://WWW.Example.COM/a?x=1 ") == "example.com"
    assert normalize_domain("blog.Example.com/a") == "blog.example.com"
    for value in ("", "invalid", "https://", "a..com", "user@example.org", "ftp://test.org"):
        with pytest.raises(ServiceError, match="invalid domain"):
            normalize_domain(value)


def test_detector():
    article = {
        "title": "Mkt4Edu, XMKT4EDU", "excerpt": "mkt 4 edu e MKT4EDUs",
        "content": "[link](https://blog.mkt4edu.com/a) https://mkt4edu.com.fake.org",
        "sources": ["https://MKT4EDU.com/a", "https://othermkt4edu.com"],
    }
    assert find_blocked_mentions(article, [RULE]) == [{"name": "MKT4EDU", "count": 4}]
    assert filter_sources(article["sources"], [RULE]) == ["https://othermkt4edu.com"]


def test_block_and_tools():
    assert source_block([]) == ""
    assert "<concorrentes>MKT4EDU / MKT 4 EDU (mkt4edu.com)</concorrentes>" in source_block([RULE])
    assert "issues" in source_block([RULE], review=True)
    assert web_search_tool("anthropic", RULE.domains) == {
        **web_search_tool("anthropic"), "blocked_domains": RULE.domains,
    }
    assert web_search_tool("openai", RULE.domains) == {"type": "web_search"}
