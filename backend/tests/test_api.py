import httpx

from tests.conftest import register


def upload(client, auth, name="hello.txt", data=b"hello world", ctype="text/plain", folder=None):
    r = client.post(
        "/api/uploads",
        headers=auth,
        json={"name": name, "size": len(data), "content_type": ctype, "folder_id": folder},
    )
    assert r.status_code == 201, r.text
    init = r.json()
    parts = []
    if init["mode"] == "single":
        put = httpx.put(init["url"], content=data, headers={"Content-Type": ctype})
        assert put.status_code == 200, put.text
    else:
        size = init["part_size"]
        for p in init["parts"]:
            n = p["part_number"]
            put = httpx.put(p["url"], content=data[(n - 1) * size : n * size])
            assert put.status_code == 200, put.text
            parts.append({"part_number": n, "etag": put.headers["etag"]})
    r = client.post(f"/api/uploads/{init['file_id']}/complete", headers=auth, json={"parts": parts})
    assert r.status_code == 200, r.text
    return r.json()


def test_auth_flow(client):
    auth = register(client)
    me = client.get("/api/auth/me", headers=auth).json()
    assert me["email"] == "a@example.com" and me["used_bytes"] == 0
    assert (
        client.post(
            "/api/auth/register",
            json={"email": "a@example.com", "name": "B", "password": "password123"},
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/auth/login", json={"email": "a@example.com", "password": "wrongpass"}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login", json={"email": "A@example.com", "password": "password123"}
        ).status_code
        == 200
    )
    # the refresh cookie set by login issues a new access token
    assert client.post("/api/auth/refresh").status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_single_upload_download_and_usage(client, auth):
    f = upload(client, auth)
    assert f["size"] == 11
    assert client.get("/api/auth/me", headers=auth).json()["used_bytes"] == 11
    url = client.get(f"/api/files/{f['id']}/url", headers=auth).json()["url"]
    assert httpx.get(url).content == b"hello world"
    names = [x["name"] for x in client.get("/api/files", headers=auth).json()["files"]]
    assert names == ["hello.txt"]


def test_multipart_upload(client, auth):
    data = bytes(range(256)) * (7 * 1024 * 1024 // 256 + 1)  # ~7 MB, over the threshold
    f = upload(client, auth, name="big.bin", data=data, ctype="application/octet-stream")
    url = client.get(f"/api/files/{f['id']}/url", headers=auth).json()["url"]
    assert httpx.get(url).content == data


def test_size_mismatch_is_rejected(client, auth):
    r = client.post(
        "/api/uploads",
        headers=auth,
        json={"name": "x.txt", "size": 100, "content_type": "text/plain"},
    ).json()
    httpx.put(r["url"], content=b"short", headers={"Content-Type": "text/plain"})
    assert (
        client.post(f"/api/uploads/{r['file_id']}/complete", headers=auth, json={}).status_code
        == 400
    )


def test_quota(client, auth):
    r = client.post(
        "/api/uploads",
        headers=auth,
        json={"name": "huge", "size": 21 * 1024 * 1024, "content_type": "video/mp4"},
    )
    assert r.status_code == 507


def test_folders_search_and_filters(client, auth):
    docs = client.post("/api/folders", headers=auth, json={"name": "Docs"}).json()
    sub = client.post(
        "/api/folders", headers=auth, json={"name": "Sub", "parent_id": docs["id"]}
    ).json()
    upload(client, auth, name="notes.txt", folder=sub["id"])
    upload(client, auth, name="cat.png", data=b"\x89PNG fake", ctype="image/png")

    root = client.get("/api/files", headers=auth).json()
    assert [f["name"] for f in root["folders"]] == ["Docs"]
    assert [f["name"] for f in root["files"]] == ["cat.png"]

    inside = client.get(f"/api/files?folder_id={sub['id']}", headers=auth).json()
    assert [b["name"] for b in inside["breadcrumbs"]] == ["Docs", "Sub"]
    assert [f["name"] for f in inside["files"]] == ["notes.txt"]

    found = client.get("/api/files?q=note", headers=auth).json()["files"]
    assert [f["name"] for f in found] == ["notes.txt"]
    images = client.get("/api/files?type=image", headers=auth).json()["files"]
    assert [f["name"] for f in images] == ["cat.png"]
    docs_only = client.get("/api/files?type=document", headers=auth).json()["files"]
    assert [f["name"] for f in docs_only] == ["notes.txt"]

    # a folder cannot move into its own subfolder
    r = client.patch(
        f"/api/folders/{docs['id']}", headers=auth, json={"move": True, "parent_id": sub["id"]}
    )
    assert r.status_code == 400

    # deleting a folder trashes what was inside
    assert client.delete(f"/api/folders/{docs['id']}", headers=auth).status_code == 204
    trash = client.get("/api/files?view=trash", headers=auth).json()["files"]
    assert [f["name"] for f in trash] == ["notes.txt"] and trash[0]["folder_id"] is None


def test_trash_restore_and_purge(client, auth):
    f = upload(client, auth)
    client.delete(f"/api/files/{f['id']}", headers=auth)
    assert client.get("/api/files", headers=auth).json()["files"] == []
    client.post(f"/api/files/{f['id']}/restore", headers=auth)
    assert len(client.get("/api/files", headers=auth).json()["files"]) == 1
    client.delete(f"/api/files/{f['id']}", headers=auth)
    assert client.delete("/api/trash", headers=auth).status_code == 204
    assert client.get("/api/auth/me", headers=auth).json()["used_bytes"] == 0
    assert client.get(f"/api/files/{f['id']}/url", headers=auth).status_code == 404


def test_users_cannot_see_each_other(client, auth):
    f = upload(client, auth)
    other = register(client, "b@example.com")
    assert client.get(f"/api/files/{f['id']}/url", headers=other).status_code == 404
    assert client.delete(f"/api/files/{f['id']}", headers=other).status_code == 404
    assert client.get("/api/files", headers=other).json()["files"] == []


def test_share_links(client, auth):
    f = upload(client, auth)
    open_share = client.post(f"/api/files/{f['id']}/shares", headers=auth, json={}).json()
    meta = client.get(f"/api/public/shares/{open_share['token']}").json()
    assert meta["name"] == "hello.txt" and meta["requires_password"] is False
    url = client.post(
        f"/api/public/shares/{open_share['token']}/access?download=true", json={}
    ).json()["url"]
    assert httpx.get(url).content == b"hello world"

    locked = client.post(
        f"/api/files/{f['id']}/shares", headers=auth, json={"password": "s3cret"}
    ).json()
    assert client.post(f"/api/public/shares/{locked['token']}/access", json={}).status_code == 403
    assert (
        client.post(
            f"/api/public/shares/{locked['token']}/access", json={"password": "s3cret"}
        ).status_code
        == 200
    )

    shares = client.get(f"/api/files/{f['id']}/shares", headers=auth).json()
    assert {s["download_count"] for s in shares} == {0, 1}

    client.delete(f"/api/shares/{open_share['id']}", headers=auth)
    assert client.get(f"/api/public/shares/{open_share['token']}").status_code == 404
    # trashed files stop being shared
    client.delete(f"/api/files/{f['id']}", headers=auth)
    assert client.get(f"/api/public/shares/{locked['token']}").status_code == 404
