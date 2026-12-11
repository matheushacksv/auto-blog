import io
import re

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.media import services
from apps.media.models import MediaFile
from core.exceptions import InvalidData, NotAllowed, NotFound

pytestmark = pytest.mark.django_db

PATH_RE = re.compile(r"^uploads/\d{4}/\d{2}/[0-9a-f-]{36}\.webp$")


def stored_image(media: MediaFile) -> Image.Image:
    with default_storage.open(media.file.name) as fh:
        img = Image.open(io.BytesIO(fh.read()))
        img.load()
    return img


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP", "GIF"])
def test_valid_formats_become_webp(staff, image_factory, fmt):
    media = services.upload_media_service(staff, image_factory(fmt))
    img = stored_image(media)
    assert img.format == "WEBP"
    assert PATH_RE.match(media.file.name)
    assert media.content_type == "image/webp"
    assert (media.width, media.height) == (40, 30) == img.size
    assert media.size == default_storage.size(media.file.name)
    assert media.uploaded_by == staff
    assert media.original_name == f"foto.{fmt.lower()}"


def test_alpha_is_preserved(staff, image_factory):
    media = services.upload_media_service(staff, image_factory("PNG", mode="RGBA", color=(255, 0, 0, 0)))
    assert stored_image(media).mode == "RGBA"


def test_palette_png_with_transparency_keeps_alpha(staff):
    buf = io.BytesIO()
    Image.new("P", (10, 10)).save(buf, format="PNG", transparency=0)
    up = SimpleUploadedFile("p.png", buf.getvalue())
    assert stored_image(services.upload_media_service(staff, up)).mode == "RGBA"


def test_exif_is_stripped(staff):
    exif = Image.Exif()
    exif[0x010F] = "CameraMaker"  # Make
    exif[0x8825] = {1: "S", 2: (23.0, 33.0, 0.0)}  # GPS
    buf = io.BytesIO()
    Image.new("RGB", (20, 20), "blue").save(buf, format="JPEG", exif=exif)
    assert Image.open(io.BytesIO(buf.getvalue())).getexif().get(0x010F) == "CameraMaker"

    media = services.upload_media_service(staff, SimpleUploadedFile("a.jpg", buf.getvalue()))
    with default_storage.open(media.file.name) as fh:
        raw = fh.read()
    assert b"CameraMaker" not in raw and b"Exif" not in raw
    assert len(Image.open(io.BytesIO(raw)).getexif()) == 0


def test_exif_orientation_is_applied(staff):
    exif = Image.Exif()
    exif[0x0112] = 6  # rotacionar 90 horário ao exibir: 40x20 vira 20x40
    buf = io.BytesIO()
    Image.new("RGB", (40, 20), "green").save(buf, format="JPEG", exif=exif)
    media = services.upload_media_service(staff, SimpleUploadedFile("o.jpg", buf.getvalue()))
    assert (media.width, media.height) == (20, 40)
    assert stored_image(media).size == (20, 40)


def test_downscales_keeping_ratio(staff, image_factory, settings):
    settings.MEDIA_MAX_WIDTH = 100
    media = services.upload_media_service(staff, image_factory("PNG", size=(400, 200)))
    assert (media.width, media.height) == (100, 50)


def test_does_not_upscale(staff, image_factory, settings):
    settings.MEDIA_MAX_WIDTH = 100
    media = services.upload_media_service(staff, image_factory("PNG", size=(50, 20)))
    assert (media.width, media.height) == (50, 20)


def test_animated_gif_keeps_first_frame(staff):
    buf = io.BytesIO()
    frames = [Image.new("RGB", (16, 16), c) for c in ("red", "blue")]
    frames[0].save(buf, format="GIF", save_all=True, append_images=frames[1:])
    media = services.upload_media_service(staff, SimpleUploadedFile("a.gif", buf.getvalue()))
    assert getattr(stored_image(media), "n_frames", 1) == 1


def test_text_renamed_png_rejected(staff):
    up = SimpleUploadedFile("fake.png", b"isso nao e imagem", content_type="image/png")
    with pytest.raises(InvalidData):
        services.upload_media_service(staff, up)
    assert MediaFile.objects.count() == 0


def test_truncated_image_rejected(staff, image_factory):
    up = image_factory("PNG")
    up = SimpleUploadedFile("t.png", up.read()[:40])
    with pytest.raises(InvalidData):
        services.upload_media_service(staff, up)


def test_svg_rejected(staff):
    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    with pytest.raises(InvalidData):
        services.upload_media_service(staff, SimpleUploadedFile("x.svg", svg, content_type="image/svg+xml"))


def test_unsupported_raster_format_rejected(staff, image_factory):
    with pytest.raises(InvalidData):
        services.upload_media_service(staff, image_factory("BMP"))


def test_oversized_rejected(staff, image_factory, settings):
    settings.MEDIA_MAX_UPLOAD_MB = 0
    with pytest.raises(InvalidData, match="too large"):
        services.upload_media_service(staff, image_factory("PNG"))


def test_decompression_bomb_rejected_by_pixel_cap(staff, image_factory, monkeypatch):
    monkeypatch.setattr(services, "MAX_PIXELS", 100)
    with pytest.raises(InvalidData, match="dimensions"):
        services.upload_media_service(staff, image_factory("PNG", size=(20, 20)))


def test_decompression_bomb_rejected_by_pillow(staff, image_factory, monkeypatch):
    # limite do próprio Pillow: acima de 2x vira DecompressionBombError; acima de 1x, warning
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    with pytest.raises(InvalidData, match="dimensions"):
        services.upload_media_service(staff, image_factory("PNG", size=(20, 20)))
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 300)
    with pytest.raises(InvalidData, match="dimensions"):
        services.upload_media_service(staff, image_factory("PNG", size=(20, 20)))


def test_upload_requires_staff(reader, image_factory):
    with pytest.raises(NotAllowed):
        services.upload_media_service(reader, image_factory("PNG"))


def test_list_newest_first_and_staff_only(staff, reader, image_factory):
    first = services.upload_media_service(staff, image_factory("PNG"))
    second = services.upload_media_service(staff, image_factory("PNG"))
    assert list(services.list_media_service(staff)) == [second, first]
    with pytest.raises(NotAllowed):
        services.list_media_service(reader)


def test_delete_removes_row_and_object(staff, image_factory):
    media = services.upload_media_service(staff, image_factory("PNG"))
    name = media.file.name
    assert default_storage.exists(name)
    services.delete_media_service(staff, media.pk)
    assert not default_storage.exists(name)
    assert not MediaFile.objects.exists()


def test_delete_missing_and_permission(staff, reader, image_factory):
    with pytest.raises(NotFound):
        services.delete_media_service(staff, 999)
    media = services.upload_media_service(staff, image_factory("PNG"))
    with pytest.raises(NotAllowed):
        services.delete_media_service(reader, media.pk)


def test_model_str_and_url(staff, image_factory):
    media = services.upload_media_service(staff, image_factory("PNG", name="capa.png"))
    assert str(media) == "capa.png"
    assert media.url.endswith(media.file.name)
    unnamed = MediaFile(file=ContentFile(b"x", name="a/b.webp"))
    assert str(unnamed) == "a/b.webp"
