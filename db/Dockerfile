FROM python:3.13-slim
WORKDIR /db
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
USER nobody
CMD ["alembic", "upgrade", "head"]
