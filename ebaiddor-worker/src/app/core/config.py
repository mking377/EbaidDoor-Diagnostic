from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="EBAIDDOOR_",
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "EbaidDoor"
    app_version: str = "0.1.0"
    environment: str = "development"

    database_url: str = f"sqlite:///{PROJECT_ROOT / 'data' / 'ebaiddor.db'}"
    media_root: Path = PROJECT_ROOT / "data" / "uploads"
    media_url_prefix: str = "/media"
    max_image_size_mb: int = 1
    max_image_upload_size_mb: int = 10
    imagekit_url_endpoint: str = "https://ik.imagekit.io/c9iqplurd"
    imagekit_private_key: str | None = None

    jwt_secret_key: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 30


settings = Settings()
