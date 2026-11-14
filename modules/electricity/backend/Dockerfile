FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV ELECTRICITY_HOST=0.0.0.0 ELECTRICITY_PORT=5102 ELECTRICITY_SOLVER=nodal
EXPOSE 5102
CMD ["python", "run.py"]
