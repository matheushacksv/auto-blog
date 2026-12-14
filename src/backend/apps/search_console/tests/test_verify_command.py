import pytest
from django.core.management import CommandError, call_command


@pytest.mark.django_db
def test_verify_requires_config():
    with pytest.raises(CommandError):
        call_command("search_console_verify", "token")
