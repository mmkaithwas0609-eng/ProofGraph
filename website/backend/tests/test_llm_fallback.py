import httpx

from ai import llm


def install_transport(monkeypatch, handler):
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        llm,
        "_client_factory",
        lambda timeout: httpx.Client(transport=transport, timeout=timeout),
    )
    monkeypatch.setattr(llm, "_CIRCUIT_UNTIL", {})


def test_fallback_uses_local_three_b_model_when_configured_service_is_down(monkeypatch):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.port, request.url.path))
        if request.url.port == 11435:
            return httpx.Response(503)
        if request.method == "GET":
            return httpx.Response(200, json={"models": [{"name": "llama3.2:3b"}]})
        return httpx.Response(200, json={"message": {"content": "local answer"}}, request=request)

    install_transport(monkeypatch, handler)
    monkeypatch.setattr(llm, "_ollama_url", lambda: "http://127.0.0.1:11435")

    result = llm.chat_with_fallback("qwen2.5:3b", "system", "question")

    assert result.text == "local answer"
    assert result.model == "llama3.2:3b"
    assert result.fallback_used == "local_llama3.2:3b"
    assert requests == [
        ("GET", 11435, "/api/tags"),
        ("GET", 11434, "/api/tags"),
        ("POST", 11434, "/api/chat"),
    ]


def test_fallback_returns_keyword_only_when_both_local_services_are_down(monkeypatch):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.port))
        return httpx.Response(503)

    install_transport(monkeypatch, handler)
    monkeypatch.setattr(llm, "_ollama_url", lambda: "http://127.0.0.1:11435")

    result = llm.chat_with_fallback("qwen2.5:3b", "system", "question")

    assert result.text is None
    assert result.model is None
    assert result.fallback_used == "keyword_only"
    assert requests == [("GET", 11435), ("GET", 11434)]


def test_health_failure_opens_the_thirty_second_circuit(monkeypatch):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.port))
        return httpx.Response(503)

    install_transport(monkeypatch, handler)
    monkeypatch.setattr(llm, "_ollama_url", lambda: "http://127.0.0.1:11435")
    llm.chat_with_fallback("qwen2.5:3b", "system", "question")
    llm.chat_with_fallback("qwen2.5:3b", "system", "question")

    assert requests.count(("GET", 11435)) == 1
    assert requests.count(("GET", 11434)) == 1
