class ServiceError(Exception):
    status_code = 400

    def __init__(self, detail: str | list[str], *, code: str | None = None, field: str | None = None):
        self.detail = detail
        self.code = code  # identificador estável (snake_case) para o frontend traduzir
        self.field = field  # campo de entrada a que o erro se refere
        super().__init__(detail if isinstance(detail, str) else "; ".join(detail))


class InvalidData(ServiceError):
    status_code = 422


class Conflict(ServiceError):
    status_code = 409


class NotAllowed(ServiceError):
    status_code = 403


class NotFound(ServiceError):
    status_code = 404
