import io
import uuid
import warnings

from django.conf import settings
from django.core.files.base import ContentFile
from django.db.models import QuerySet
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

from apps.media.models import MediaFile
from core.exceptions import InvalidData, NotFound
from core.permissions import ensure_staff

# Formatos raster aceitos, identificados pelo conteúdo (nunca por extensão/content-type).
# SVG fica de fora de propósito: é XML e pode carregar script.
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF"}
OUTPUT_CONTENT_TYPE = "image/webp"
WEBP_QUALITY = 82
# Teto de pixels decodificados (24 MP): decodificar ocupa ~16 MB por megapixel, e o container da API tem
# 768 MB para 2 workers. Uma foto de 31 MP derrubou o worker (OOM). O painel reduz no navegador antes.
MAX_PIXELS = 24_000_000


def _max_bytes() -> int:
    return settings.MEDIA_MAX_UPLOAD_MB * 1024 * 1024


def process_image(uploaded_file) -> tuple[bytes, int, int]:
    """Valida pelo conteúdo e devolve (webp, largura, altura) sem metadados.

    GIF animado: só o primeiro quadro é mantido (WebP estático).
    """
    if uploaded_file.size > _max_bytes():
        raise InvalidData(f"file too large (max {settings.MEDIA_MAX_UPLOAD_MB} MB)", code="file_too_large", field="file")

    uploaded_file.seek(0)
    data = uploaded_file.read()
    invalid = InvalidData("invalid image: send a JPEG, PNG, WEBP or GIF file", code="invalid_image", field="file")
    try:
        # warnings viram erro: DecompressionBombWarning já indica imagem grande demais
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            probe = Image.open(io.BytesIO(data))
            if probe.format not in ALLOWED_FORMATS:
                raise invalid
            if probe.width * probe.height > MAX_PIXELS:
                raise InvalidData("image dimensions too large", code="image_too_large", field="file")
            probe.verify()  # verify() invalida o objeto; por isso reabrimos
            image = Image.open(io.BytesIO(data))
            image.load()
    except InvalidData:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise InvalidData("image dimensions too large", code="image_too_large", field="file") from None
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise invalid from None

    image = ImageOps.exif_transpose(image)  # aplica a rotação do EXIF antes de descartá-lo
    has_alpha = image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info
    # convert() gera uma imagem nova, sem EXIF/GPS/ICC herdados
    image = image.convert("RGBA" if has_alpha else "RGB")

    max_width = settings.MEDIA_MAX_WIDTH
    if image.width > max_width:
        height = max(1, round(image.height * max_width / image.width))
        image = image.resize((max_width, height), Image.Resampling.LANCZOS)

    out = io.BytesIO()
    image.save(out, format="WEBP", quality=WEBP_QUALITY, method=4)
    return out.getvalue(), image.width, image.height


def upload_media_service(user, uploaded_file) -> MediaFile:
    ensure_staff(user)
    return store_media(uploaded_file, uploaded_by=user)


def store_media(uploaded_file, *, uploaded_by=None) -> MediaFile:
    data, width, height = process_image(uploaded_file)
    now = timezone.now()
    name = f"uploads/{now:%Y}/{now:%m}/{uuid.uuid4()}.webp"
    media = MediaFile(
        original_name=(getattr(uploaded_file, "name", "") or "")[:255],
        content_type=OUTPUT_CONTENT_TYPE,
        width=width,
        height=height,
        size=len(data),
        uploaded_by=uploaded_by,
    )
    media.file.save(name, ContentFile(data), save=False)
    media.save()
    return media


def list_media_service(user) -> QuerySet[MediaFile]:
    ensure_staff(user)
    return MediaFile.objects.all()


def delete_media_service(user, media_id: int) -> None:
    ensure_staff(user)
    media = MediaFile.objects.filter(pk=media_id).first()
    if media is None:
        raise NotFound("media not found", code="media_not_found")
    media.file.delete(save=False)  # remove o objeto do storage antes da linha
    media.delete()
