import os

from workers import asgi, env

os.environ["EBAIDDOOR_DATABASE_URL"] = "postgresql+pg8000://hyperdrive"
os.environ["EBAIDDOOR_ENVIRONMENT"] = "cloudflare"
os.environ["EBAIDDOOR_JWT_SECRET_KEY"] = env.EBAIDDOOR_JWT_SECRET_KEY
os.environ["EBAIDDOOR_IMAGEKIT_PRIVATE_KEY"] = env.EBAIDDOOR_IMAGEKIT_PRIVATE_KEY

from app.main import app

Default = asgi.entrypoint(app)
