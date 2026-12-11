import pytest

pytestmark = pytest.mark.django_db


def test_admin_changelist_renders(client, user_factory, testimonial_factory):
    admin = user_factory(email="root@blog.com", is_staff=True, is_superuser=True)
    testimonial_factory("Cliente Visivel", company="Acme")
    client.force_login(admin)
    res = client.get("/admin/testimonials/testimonial/")
    assert res.status_code == 200
    assert b"Cliente Visivel" in res.content
