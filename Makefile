.PHONY: up down maintenance-on maintenance-off migrate seed test lint
up:
	docker compose up -d --build
down:
	docker compose down
maintenance-on:
	docker compose stop api
maintenance-off:
	docker compose start api
migrate:
	docker compose exec api alembic upgrade head
seed:
	docker compose exec api python -m app.seed
test:
	docker compose exec api pytest
lint:
	docker compose exec api ruff check app tests

