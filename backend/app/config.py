"""Application configuration loaded from environment variables using Pydantic Settings."""

from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "RESILIO Flash Flood Resilience API"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/resilio"

    # JWT Authentication & RBAC
    JWT_SECRET: str = "resilio-super-secure-jwt-signing-key-production-grade-2026"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours persistent session

    # OTP & MFA
    DEV_OTP_CODE: str = "123456"
    DEV_MFA_CODE: str = "000000"
    OTP_EXPIRY_MINUTES: int = 5

    # OpenWeatherMap
    OPENWEATHER_API_KEY: str = ""
    WEATHER_POLL_INTERVAL_SECONDS: int = 60
    ENABLE_WEATHER_WORKER: bool = True

    # Media Upload Storage
    MEDIA_UPLOAD_DIR: str = "uploads/media"
    MAX_UPLOAD_SIZE_BYTES: int = 10 * 1024 * 1024  # 10 MB

    # CORS
    ALLOWED_ORIGINS: Union[str, List[str]] = [
        "http://localhost:3000",
        "http://localhost:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:5173",
    ]

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            return v
        return ["*"]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )


settings = Settings()
