/**
 * Public catalog plus signed-in create/draft/publish.
 */
(function (global) {
    const config = global.AgriviaConfig;

    function apiUrl(path) {
        return `${config.apiBasePath}${path}`;
    }

    async function parseJson(response) {
        const text = await response.text();
        if (!text) {
            return {};
        }
        try {
            return JSON.parse(text);
        } catch (err) {
            const trimmed = text.replace(/\s+/g, " ").trim();
            if (trimmed && trimmed.length < 160 && trimmed[0] !== "<") {
                throw new Error(trimmed);
            }
            throw new Error("The guides API returned an unexpected response.");
        }
    }

    function farmId() {
        const auth = global.AgriviaAuth;
        return (auth && auth.getFarmUuid && auth.getFarmUuid()) || "";
    }

    function authHeaders(extra) {
        const headers = { Accept: "application/json", ...(extra || {}) };
        const token = global.AgriviaAuth && global.AgriviaAuth.getSessionToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
        return headers;
    }

    async function request(path, options) {
        const response = await fetch(apiUrl(path), {
            ...(options || {}),
            headers: authHeaders(options && options.headers),
        });
        const data = await parseJson(response);
        if (!response.ok) {
            const detail = data.detail || data.error || data.message;
            throw new Error(typeof detail === "string" ? detail : "Guides could not be loaded.");
        }
        return data;
    }

    function queryString(params) {
        const search = new URLSearchParams();
        Object.keys(params).forEach((key) => {
            const value = params[key];
            if (value === undefined || value === null || value === "") {
                return;
            }
            search.set(key, String(value));
        });
        const encoded = search.toString();
        return encoded ? `?${encoded}` : "";
    }

    function writeBody(fields) {
        return JSON.stringify({
            title: fields.title || "",
            summary: fields.summary || "",
            bodyHtml: fields.bodyHtml || "",
            primaryTab: fields.primaryTab || "growing",
            videoUrl: fields.videoUrl || "",
            videoTitle: fields.videoTitle || "",
            status: fields.status || "draft",
            query: fields.query || "",
            format: fields.format || "document",
            outcome: fields.outcome || "",
            deviceUuid: fields.deviceUuid || farmId(),
        });
    }

    function decodeEntities(text) {
        return String(text || "")
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&quot;/gi, "\"")
            .replace(/&#39;/gi, "'");
    }

    function looksLikeMarkdown(text) {
        return /(^|\n)\s{0,3}#{1,3}\s|\*\*[^*]+\*\*|!\[[^\]]*\]\(https:\/\/[^)]+\)|(^|\n)\s*[-*]\s+\S/m.test(String(text || ""));
    }

    function unwrapStoredBody(raw) {
        const value = String(raw || "").trim();
        if (!value) {
            return "";
        }
        if (!/<[a-z][\s\S]*>/i.test(value)) {
            return value;
        }
        const unwrapped = decodeEntities(
            value
                .replace(/<br\s*\/?>/gi, "\n")
                .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
                .replace(/<\/?p[^>]*>/gi, "")
                .replace(/<\/?(div|span)[^>]*>/gi, "")
        ).replace(/\n{3,}/g, "\n\n").trim();
        if (looksLikeMarkdown(unwrapped)) {
            return unwrapped;
        }
        return value;
    }

    function escapeText(text) {
        return String(text || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function inlineMarkdown(text) {
        let out = escapeText(text);
        out = out.replace(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy">');
        out = out.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener noreferrer" target="_blank">$1</a>');
        out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
        out = out.replace(/(^|[^*\n])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
        return out;
    }

    function markdownToSafeHtml(source) {
        const raw = String(source || "").trim();
        if (!raw) {
            return "";
        }
        const plain = unwrapStoredBody(raw);
        if (plain !== raw && !looksLikeMarkdown(plain) && /<[a-z][\s\S]*>/i.test(raw)) {
            return raw.replace(/<script[\s\S]*?<\/script>/gi, "");
        }
        if (/<[a-z][\s\S]*>/i.test(plain) && !looksLikeMarkdown(plain)) {
            return plain.replace(/<script[\s\S]*?<\/script>/gi, "");
        }
        const blocks = plain.replace(/\r\n/g, "\n").split(/\n{2,}/);
        const html = [];
        blocks.forEach((block) => {
            const lines = block.split("\n").map((line) => line.trimEnd()).filter((line, index, all) => {
                return line.trim() || all.length === 1;
            });
            if (!lines.length) {
                return;
            }
            const heading = lines[0].match(/^(#{1,3})\s+(.+)$/);
            if (heading && lines.length === 1) {
                const level = Math.min(3, heading[1].length);
                const tag = level === 1 ? "h2" : `h${level}`;
                html.push(`<${tag}>${inlineMarkdown(heading[2].trim())}</${tag}>`);
                return;
            }
            if (lines.every((line) => /^\s*[-*]\s+/.test(line))) {
                const items = lines.map((line) => `<li>${inlineMarkdown(line.replace(/^\s*[-*]\s+/, ""))}</li>`).join("");
                html.push(`<ul>${items}</ul>`);
                return;
            }
            if (lines.every((line) => /^\s*\d+\.\s+/.test(line))) {
                const items = lines.map((line) => `<li>${inlineMarkdown(line.replace(/^\s*\d+\.\s+/, ""))}</li>`).join("");
                html.push(`<ol>${items}</ol>`);
                return;
            }
            html.push(`<p>${lines.map((line) => inlineMarkdown(line.trim())).join("<br>")}</p>`);
        });
        return html.join("");
    }

    function displayBodyHtml(raw) {
        const value = String(raw || "").trim();
        if (!value) {
            return "";
        }
        const plain = unwrapStoredBody(value);
        if (looksLikeMarkdown(plain)) {
            return markdownToSafeHtml(plain);
        }
        return value.replace(/<script[\s\S]*?<\/script>/gi, "");
    }

    global.AgriviaGuidesFormat = {
        looksLikeMarkdown: looksLikeMarkdown,
        unwrapStoredBody: unwrapStoredBody,
        markdownToSafeHtml: markdownToSafeHtml,
        displayBodyHtml: displayBodyHtml,
    };

    global.AgriviaGuidesApi = {
        list: function (options) {
            const opts = options || {};
            return request(`/guides${queryString({
                tab: opts.tab || "documents",
                q: opts.q || "",
                topic: opts.topic || "",
                outcome: opts.outcome || "",
                limit: opts.limit || "",
                offset: opts.offset || "",
                sort: opts.sort || "",
            })}`);
        },
        get: function (slug) {
            return request(`/guides/${encodeURIComponent(slug)}${queryString({ deviceUuid: farmId() })}`);
        },
        mine: function () {
            return request(`/guides/mine${queryString({ deviceUuid: farmId() })}`);
        },
        create: function (fields) {
            return request("/guides", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: writeBody(fields),
            });
        },
        update: function (slug, fields) {
            return request(`/guides/${encodeURIComponent(slug)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: writeBody(fields),
            });
        },
        draft: function (query, primaryTab, videoUrl) {
            return request("/guides/draft", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: query,
                    primaryTab: primaryTab || "growing",
                    videoUrl: videoUrl || "",
                    deviceUuid: farmId(),
                }),
            });
        },
        vote: function (slug, vote) {
            return request(`/guides/${encodeURIComponent(slug)}/vote`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ vote: vote, deviceUuid: farmId() }),
            });
        },
        comments: function (slug) {
            return request(`/guides/${encodeURIComponent(slug)}/comments`);
        },
        addComment: function (slug, body) {
            return request(`/guides/${encodeURIComponent(slug)}/comments`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ body: body, deviceUuid: farmId() }),
            });
        },
    };
})(window);
