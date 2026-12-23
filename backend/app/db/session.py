import ssl

from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.core.config import settings, PROJECT_ROOT

(PROJECT_ROOT / "data").mkdir(parents=True, exist_ok=True)

database_url = make_url(settings.database_url)
if database_url.drivername == "postgresql":
    database_url = database_url.set(drivername="postgresql+pg8000")
    database_url = database_url.difference_update_query(["sslmode", "channel_binding"])

engine_options = {"pool_pre_ping": True}
if database_url.get_backend_name() == "postgresql":
    engine_options["connect_args"] = {"ssl_context": ssl.create_default_context()}
if database_url.get_backend_name() == "sqlite":
    engine_options["connect_args"] = {
        "check_same_thread": False,
        "timeout": 10,
    }

engine = create_engine(database_url, **engine_options)

if database_url.get_backend_name() == "sqlite":
    @event.listens_for(engine, "connect")
    def configure_sqlite(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=10000")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
