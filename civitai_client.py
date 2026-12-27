"""Civitai over the network, for the scanner: a model version by file hash, a model page's
description and tags, and preview media. The API key comes from the plugin's config.json.

fetch_civitai_info tells the two failures apart: None means Civitai answered that it does not
know the file; CivitaiUnreachable means it could not be asked (no connection, timeouts, errors),
and carries why (net_proxy.failure). Requests go through Settings' proxy (net_proxy.py).

Civitai answers its API on two addresses, civitai.com and civitai.red. Some networks reach only
the second (mainland China's, a cloud server there), so when one does not answer the other is
asked, and the one that answered is asked first next time (api_hosts). The pictures stay on
image.civitai.com either way.
"""

import json
import os
import time
import urllib.error
import urllib.request
from typing import Dict, Optional

try:
    from .net_proxy import failure, urlopen
except ImportError:  # the scan process runs this as a top-level module
    from net_proxy import failure, urlopen

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
API_HOSTS = ("civitai.com", "civitai.red")
_answered = [API_HOSTS[0]]  # the address that answered last


def api_hosts():
    """Civitai's API addresses, the one that answered last first."""
    return [_answered[0]] + [host for host in API_HOSTS if host != _answered[0]]


def answered(host):
    """Notes that `host` answered (with data or a 404), so it is asked first from now on."""
    _answered[0] = host


class CivitaiUnreachable(Exception):
    """Civitai did not answer (network, timeout or server error) after the retries; args[0] says
    why ('timeout', 'refused', 'http:503' …)."""


class MediaUnreachable(Exception):
    """A preview image or video could not be fetched after the retries; args[0] says why
    ('timeout', 'http:404' …, as net_proxy.failure)."""


def _load_api_key():
    plugin_dir = os.path.dirname(os.path.abspath(__file__))
    for config_path in (os.path.join(plugin_dir, "api", "config.json"), os.path.join(plugin_dir, "config.json")):
        if not os.path.exists(config_path):
            continue
        try:
            with open(config_path, 'r', encoding='utf-8') as f:
                key = json.load(f).get("CIVITAI_API_KEY", "")
            if isinstance(key, str) and key.strip():
                return key.strip()
        except Exception as e:
            print(f"[-] 读取 config.json 失败: {e}")
    return None


CIVITAI_API_KEY = _load_api_key()


def _media_headers():
    """Headers for preview media hosts: never send the Civitai API key to CDN/object storage
    (image.civitai.com forwards Authorization on original=true to Backblaze B2, causing HTTP 401)."""
    return {"User-Agent": USER_AGENT}


def _api_request(url: str) -> urllib.request.Request:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    if CIVITAI_API_KEY:
        request.add_unredirected_header("Authorization", f"Bearer {CIVITAI_API_KEY}")
    return request


def fetch_civitai_info(file_hash: str, max_retries: int = 3) -> Optional[Dict]:
    """Civitai's record of the model version with this file hash; None when Civitai does not
    know the file (404). Raises CivitaiUnreachable when it could not be asked. Each try asks
    the other address too when the first does not answer at all."""
    why = "other"
    for attempt in range(max_retries):
        for host in api_hosts():
            url = f"https://{host}/api/v1/model-versions/by-hash/{file_hash}"
            try:
                with urlopen(_api_request(url), timeout=15) as response:
                    data = json.loads(response.read().decode('utf-8'))
                answered(host)
                return data
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    answered(host)
                    print(f"\033[93m[Skip] 模型 Hash {file_hash} 未在 Civitai 找到 (404)。\033[0m")
                    return None
                why = failure(e)
                print(f"[-] 请求异常，状态码: {e.code} (尝试 {attempt+1}/{max_retries})")
                break  # Civitai answered with an error: the other address is the same Civitai
            except urllib.error.URLError as e:
                why = failure(e)
                print(f"[-] {host} 网络请求超时或异常: {e.reason} (尝试 {attempt+1}/{max_retries})")
            except Exception as e:
                why = failure(e)
                print(f"[-] {host} 未知异常: {e} (尝试 {attempt+1}/{max_retries})")
        if attempt < max_retries - 1:
            time.sleep(2)
    print(f"\033[93m[Skip] 模型 Hash {file_hash} 网络重试失败。\033[0m")
    raise CivitaiUnreachable(why)


def _no_such_model(error) -> bool:
    """Whether a 404 is Civitai's own answer ({"error": "No model with id …"}), not a page of something on the way."""
    try:
        return "error" in json.loads(error.read(4096))
    except (OSError, ValueError, TypeError):
        return False


def ask_model_page(model_id) -> Optional[dict]:
    """The page-level facts missing from the by-hash record; None when Civitai says it has no such model
    page (deleted, taken down or hidden). Raises CivitaiUnreachable when it gave no usable answer; the
    other address is asked too when the first does not answer at all."""
    why = "other"
    for host in api_hosts():
        try:
            with urlopen(_api_request(f"https://{host}/api/v1/models/{model_id}"), timeout=10) as response:
                page = json.loads(response.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 404 and _no_such_model(e):
                answered(host)
                return None
            raise CivitaiUnreachable(failure(e)) from e
        except Exception as e:
            why = failure(e)
            continue
        answered(host)
        if not isinstance(page, dict) or str(page.get("id", model_id)) != str(model_id):
            break
        return {key: page[key] for key in ("description", "tags") if key in page}
    raise CivitaiUnreachable(why)


def fetch_model_page(model_id) -> dict:
    """The same for a scan, which goes on without them: {} when there is nothing to take."""
    try:
        return ask_model_page(model_id) or {}
    except CivitaiUnreachable as e:
        print(f"[-] 获取模型主页信息失败: {e}")
        return {}


def fetch_model_description(model_id) -> str:
    """Description-only caller used by the explicit site connectivity check."""
    return fetch_model_page(model_id).get("description") or ""


def download_media(url: str, base_path: str, max_retries: int = 3):
    """Downloads an image or video to base_path + the extension its type calls for and returns
    that path; raises MediaUnreachable with why when every try failed."""
    why = "other"
    for attempt in range(max_retries):
        try:
            with urlopen(urllib.request.Request(url, headers=_media_headers()), timeout=15) as response:
                content_type = response.headers.get("Content-Type", "").lower()
                ext = ".png"
                if "video/mp4" in content_type: ext = ".mp4"
                elif "video/webm" in content_type: ext = ".webm"
                elif "image/jpeg" in content_type: ext = ".jpg"
                elif "image/webp" in content_type: ext = ".webp"
                elif url.endswith(".mp4"): ext = ".mp4"
                final_path = base_path + ext
                with open(final_path, 'wb') as f:
                    while True:
                        chunk = response.read(8192)
                        if not chunk:
                            break
                        f.write(chunk)
                return final_path
        except urllib.error.HTTPError as e:
            why = failure(e)
            print(f"[-] 媒体下载失败，状态码: {e.code} (尝试 {attempt+1}/{max_retries})")
        except urllib.error.URLError as e:
            why = failure(e)
            print(f"[-] 媒体下载网络异常: {e.reason} (尝试 {attempt+1}/{max_retries})")
        except Exception as e:  # a read that timed out half-way, a file that could not be written
            why = failure(e)
            print(f"[-] 媒体下载出错: {e} (尝试 {attempt+1}/{max_retries})")
    raise MediaUnreachable(why)
