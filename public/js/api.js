export class ApiError extends Error {
  constructor(status, { code, message, details } = {}) {
    super(message || `요청에 실패했습니다 (${status}).`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function loginUrl() {
  return `/login.html?${new URLSearchParams({ next: location.pathname + location.search })}`;
}

// JSON을 요청하고 204는 null로 반환한다. 401은 allow401에 따라 로그인으로 이동하며 모든 HTTP 오류를 전달한다.
export async function api(path, { method = "GET", body, allow401 = false } = {}) {
  const options = { method, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new Error("서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  if (response.status === 204) return null;
  if (response.ok) return response.json();

  const payload = await response.json().catch(() => null);
  if (response.status === 401 && !allow401) location.assign(loginUrl());
  throw new ApiError(response.status, payload?.error);
}

// 400의 필드 오류와 401·404·409 등의 서버 메시지를 화면에 표시한다.
export function showError(target, error) {
  const details = Array.isArray(error.details)
    ? error.details.map(({ field, message }) => `${field}: ${message}`)
    : [];
  target.classList.add("error");
  target.textContent = [error.message, ...details].join("\n");
}

export function showMessage(target, message) {
  target.classList.remove("error");
  target.textContent = message;
}
