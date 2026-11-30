from pydantic_settings import BaseSettings, SettingsConfigDict
import os

class Settings(BaseSettings):
    app_name: str = "Machine Maintenance Studio TH"
    environment: str = "production"
    port: int = int(os.getenv("PORT", "8000"))
    host: str = "0.0.0.0"
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./data/maint_modern.db")
    cors_origins: list[str] = ["*"]

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()
