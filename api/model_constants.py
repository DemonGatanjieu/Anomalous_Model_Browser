"""Shared model catalog, media, and recovery constants."""

try:
    from ..model_sidecars import CIVITAI_BACKUP_SUFFIXES, MEDIA_EXTENSIONS, MODEL_EXTENSIONS, SIDECAR_SUFFIXES
except ImportError:
    from model_sidecars import CIVITAI_BACKUP_SUFFIXES, MEDIA_EXTENSIONS, MODEL_EXTENSIONS, SIDECAR_SUFFIXES

PREVIEW_SUFFIXES = tuple(f'.preview{ext}' for ext in MEDIA_EXTENSIONS)
RESOLVABLE_MODEL_TYPES = (
    'checkpoints', 'loras', 'unet', 'diffusion_models', 'controlnet',
    'vae', 'vae_approx', 'clip', 'text_encoders', 'clip_vision', 'upscale_models',
    'model_patches', 'style_models',
)


def is_model_file(name):
    """Whether a file name is a model file (MODEL_EXTENSIONS, any case)."""
    return name.lower().endswith(MODEL_EXTENSIONS)
