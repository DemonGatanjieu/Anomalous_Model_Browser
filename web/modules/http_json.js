/** Asking AMB's own server and reading its JSON answer, for the modules that send requests. No DOM. */

/** The answer; a refusal throws the server's words with `status`, `code`, `reason`, `detail` and `family` as it gave them. */
export async function json(url, options) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (response.ok) return data;
    throw Object.assign(new Error(data.error || data.message || `HTTP ${response.status}`), {
        status: response.status, code: data.error || 'http', reason: data.reason || data.code || '', detail: data.detail || '', family: data.family || '',
    });
}

const posting = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const post = (url, body) => json(url, posting(body));

/** The answer, or null when there is none to use. */
export const jsonOrNull = url => fetch(url).then(response => (response.ok ? response.json() : null)).catch(() => null);

/** The answer whatever it says ({ success, code, error }): a refusal is told on the page, no server is code 'offline'. */
export async function ask(url, body) {
    try {
        const response = await fetch(url, body && posting(body));
        return await response.json().catch(() => ({ success: false, error: `HTTP ${response.status}` }));
    } catch (error) {
        return { success: false, code: 'offline', error: error.message };
    }
}
