/**
 * Homepage community strip: feed ranks, composer, likes, comments, reports, delete.
 */
(function (global) {
    const api = global.AgriviaCommunityApi;
    const RANK_TITLES = {
        near: "Community near you",
        top: "Top community posts",
        for_you: "Community for you",
    };

    let rank = "near";
    let viewer = { lat: null, lng: null, zip: "", name: "", id: "" };
    let posts = [];
    const phoneLayout = global.matchMedia("(max-width: 768px)");
    const captionObserver = typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => entries.forEach((entry) => syncCaptionToggle(entry.target)))
        : null;

    function el(id) {
        return document.getElementById(id);
    }

    function signedIn() {
        return Boolean(global.AgriviaAuth && global.AgriviaAuth.isSignedIn());
    }

    function escapeHtml(value) {
        return String(value || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function timeAgo(iso) {
        const then = Date.parse(iso);
        if (!then) {
            return "";
        }
        const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
        if (minutes < 1) {
            return "now";
        }
        if (minutes < 60) {
            return `${minutes}m`;
        }
        const hours = Math.round(minutes / 60);
        if (hours < 24) {
            return `${hours}h`;
        }
        const days = Math.round(hours / 24);
        if (days < 7) {
            return `${days}d`;
        }
        return `${Math.floor(days / 7)}w`;
    }

    function emailLocalPart(email) {
        const value = String(email || "").trim();
        const at = value.indexOf("@");
        if (at <= 0) {
            return "";
        }
        return value.slice(0, at);
    }

    function pickDisplayName() {
        const values = Array.prototype.slice.call(arguments);
        for (let i = 0; i < values.length; i += 1) {
            const raw = String(values[i] || "").trim();
            if (!raw || /^grower$/i.test(raw)) {
                continue;
            }
            if (raw.indexOf("@") !== -1) {
                const local = emailLocalPart(raw);
                if (local) {
                    return local;
                }
                continue;
            }
            return raw;
        }
        return "";
    }

    function authorLabel(post) {
        if (post && post.mine) {
            const mine = pickDisplayName(viewer.name);
            if (mine) {
                return mine;
            }
        }
        const stored = String(post && post.authorName || "").trim();
        if (stored && !/^grower$/i.test(stored)) {
            return stored;
        }
        return stored || "Grower";
    }

    function milesLabel(post) {
        if (typeof post.miles === "number" && Number.isFinite(post.miles) && post.miles <= api.NEAR_MILES) {
            return `${Math.max(1, Math.round(post.miles))} mi away`;
        }
        return post.zipCode || "";
    }

    function captionText(text) {
        return String(text || "").trim();
    }

    const TITLE_MAX = 90;
    const LABEL_MAX = 40;
    const HASHTAG_LINE = /^(#[\p{L}\p{N}_]+\s*)+$/u;
    const LINE_ICON = /^(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*|\p{RI}{2})\s*(?=\S)/u;

    /** Splits a caption into its headline, its text, and the hashtags on its last line. */
    function captionParts(post) {
        const lines = captionText(post.caption).replace(/\r\n?/g, "\n").split("\n");
        const lastLine = lines[lines.length - 1].trim();
        const hashtags = lines.length > 1 && HASHTAG_LINE.test(lastLine) ? lastLine.split(/\s+/) : [];
        if (hashtags.length) {
            lines.pop();
        }
        const hasTitle = lines[0].length <= TITLE_MAX && !/https?:\/\//.test(lines[0]);
        const title = hasTitle ? lines.shift().replace(/\*\*/g, "") : "";
        return { title: title, body: lines.join("\n").trim(), hashtags: hashtags };
    }

    /** Escapes the text first, then adds bold for **words** and makes web links clickable. */
    function inlineHtml(text) {
        return escapeHtml(text)
            .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
            .replace(/https?:\/\/(?:[^\s<&]|&amp;)+/g, (match) => {
                const url = match.replace(/[.,!?:)*]+$/, "");
                const ownSite = /^https:\/\/(www\.)?agrivia\.ai(\/|$)/.test(url);
                const target = ownSite ? "" : " target=\"_blank\" rel=\"noopener noreferrer nofollow\"";
                return `<a class="community-link" href="${url}"${target}>${url.replace(/^https?:\/\/(www\.)?/, "")}</a>${match.slice(url.length)}`;
            });
    }

    function paragraphHtml(text, canBeLabel) {
        let style = "";
        if (canBeLabel && text.length <= LABEL_MAX && !/[.!?]$/.test(text)) {
            style = " class=\"community-label\"";
        } else if (text.length <= TITLE_MAX && text.endsWith("?")) {
            style = " class=\"community-key\"";
        }
        return `<p${style}>${inlineHtml(text)}</p>`;
    }

    /** Lines that start with an emoji become highlighted points; other lines stay as paragraphs. */
    function captionHtml(caption) {
        return caption.body.split(/\n\s*\n/).map((block, index) => {
            const html = [];
            let plain = [];
            const flush = () => {
                if (plain.length) {
                    html.push(paragraphHtml(plain.join("\n"), Boolean(caption.title) && index === 0));
                    plain = [];
                }
            };
            block.split("\n").map((line) => line.trim()).filter(Boolean).forEach((line) => {
                const icon = line.match(LINE_ICON);
                if (!icon) {
                    plain.push(line);
                    return;
                }
                flush();
                html.push(`<p class="community-point"><span class="community-point-icon" aria-hidden="true">${icon[1]}</span>${inlineHtml(line.slice(icon[0].length))}</p>`);
            });
            flush();
            return html.join("");
        }).join("");
    }

    function setStatus(message, isError) {
        const node = el("communityStatus");
        if (!node) {
            return;
        }
        node.hidden = !message;
        node.textContent = message || "";
        node.classList.toggle("is-error", Boolean(isError));
        node.classList.remove("is-place-hint");
    }

    function setPlaceHint(visible) {
        const card = el("communityPlaceCard");
        if (card) {
            card.hidden = !visible;
        }
        if (visible && posts.length) {
            setStatus(`Showing recent posts. Add a ZIP on Farm, or allow location, to limit the feed to ${api.NEAR_MILES} miles.`, false);
            el("communityStatus").classList.add("is-place-hint");
        }
    }

    function requireSignIn(action) {
        if (signedIn()) {
            return true;
        }
        setStatus(`Sign in with Google to ${action}.`, true);
        const guest = el("googleSignInBtn");
        if (guest) {
            guest.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return false;
    }

    function renderEmpty(title, detail) {
        const grid = el("communityGrid");
        if (!grid) {
            return;
        }
        grid.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "community-empty paper-card";
        empty.innerHTML = `<p><strong>${escapeHtml(title)}</strong></p><p>${escapeHtml(detail)}</p>`;
        grid.appendChild(empty);
    }

    function mediaBlock(post) {
        if (post.type === "photo" && post.hasMedia) {
            return `<div class="community-photo community-photo--image"><img src="${escapeHtml(api.mediaUrl(post.id))}" alt=""></div>`;
        }
        if (post.type === "video" && post.hasMedia) {
            return `<div class="community-photo community-photo--video">
                <video src="${escapeHtml(api.mediaUrl(post.id))}" playsinline muted loop preload="metadata"></video>
                <button type="button" class="community-play" data-play-video aria-label="Play video">
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5.5v13l11-6.5-11-6.5z"></path></svg>
                </button>
            </div>`;
        }
        return "";
    }

    function tagsBlock(post, hashtags) {
        const tags = (Array.isArray(post.tags) ? post.tags.filter(Boolean) : []).concat(hashtags).slice(0, 8);
        if (!tags.length) {
            return "";
        }
        return `<div class="community-tags">${tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join("")}</div>`;
    }

    function likedByLabel(post) {
        const names = Array.isArray(post.likedBy)
            ? post.likedBy.map((name) => String(name || "").trim()).filter(Boolean)
            : [];
        const count = Number(post.likeCount) || 0;
        if (!count) {
            return "";
        }
        if (!names.length) {
            return count === 1 ? "1 person liked this" : `${count} people liked this`;
        }
        if (names.length >= count) {
            return names.join(", ");
        }
        const extra = count - names.length;
        return `${names.join(", ")} and ${extra} other${extra === 1 ? "" : "s"}`;
    }

    function likeControl(post, liked) {
        const count = Number(post.likeCount) || 0;
        const tip = likedByLabel(post);
        const tipId = `likers-${post.id}`;
        return `
            <span class="community-like-wrap">
                <button type="button" class="community-like${liked ? " is-on" : ""}" data-like="${escapeHtml(post.id)}" aria-pressed="${liked ? "true" : "false"}"${tip ? ` title="${escapeHtml(tip)}" aria-describedby="${escapeHtml(tipId)}"` : ""}>♥ ${count}</button>
                ${tip ? `<span id="${escapeHtml(tipId)}" class="community-likers" role="tooltip">${escapeHtml(tip)}</span>` : ""}
            </span>
        `;
    }

    function captionBlock(caption) {
        const title = caption.title ? `<h3 class="community-post-title">${escapeHtml(caption.title)}</h3>` : "";
        if (!caption.body) {
            return title;
        }
        return `
            ${title}
            <div class="community-caption">${captionHtml(caption)}</div>
            <button type="button" class="community-more" data-caption-toggle aria-expanded="false" hidden>Show more</button>
        `;
    }

    function commentsBlock(post) {
        const comments = Array.isArray(post.comments) ? post.comments : [];
        const items = comments.map((comment) => `
            <li class="community-comment">
                <div>
                    <strong>${escapeHtml(authorLabel(comment))}</strong>
                    <p>${escapeHtml(comment.body || "")}</p>
                </div>
                <button type="button" class="community-report" data-report-comment="${escapeHtml(post.id)}" data-comment-id="${escapeHtml(comment.id)}" aria-label="Report comment">Report</button>
            </li>
        `).join("");
        return `<ul class="community-comments">${items || "<li class=\"community-comment-empty\">No comments yet.</li>"}</ul>`;
    }

    function commentForm(post) {
        return `
            <form class="community-comment-form" data-comment-form="${escapeHtml(post.id)}">
                <label class="visually-hidden" for="comment-${escapeHtml(post.id)}">Comment</label>
                <input id="comment-${escapeHtml(post.id)}" class="form-input" maxlength="400" placeholder="Write a comment">
                <button type="submit" class="btn btn-primary btn-sm">Reply</button>
            </form>
        `;
    }

    function commentCountLabel(post) {
        return `Comment ${Number(post.commentCount) || 0}`;
    }

    function postCard(post) {
        const card = document.createElement("article");
        const media = mediaBlock(post);
        const name = authorLabel(post);
        const miles = milesLabel(post);
        const caption = captionParts(post);
        card.className = "community-card paper-card";
        card.classList.toggle("is-tall", Boolean(media) && post.type === "video");
        card.setAttribute("data-post-id", post.id);
        card.innerHTML = `
            <div class="community-who">
                <span class="community-av" aria-hidden="true">${escapeHtml((name || "G").slice(0, 1).toUpperCase())}</span>
                <strong>${escapeHtml(name)}</strong>
                <span class="community-time">${escapeHtml(timeAgo(post.createdAt))}</span>
                ${miles ? `<span class="community-meta">${escapeHtml(miles)}</span>` : ""}
            </div>
            ${media}
            <div class="community-actions">
                ${likeControl(post, Boolean(post.liked))}
                <button type="button" class="community-toggle-comments" data-toggle-comments="${escapeHtml(post.id)}">${commentCountLabel(post)}</button>
                ${post.mine
                    ? `<button type="button" class="community-delete" data-delete-post="${escapeHtml(post.id)}" aria-label="Delete your post">Delete</button>`
                    : `<button type="button" class="community-report" data-report-post="${escapeHtml(post.id)}" aria-label="Report post">Report</button>`}
            </div>
            <div class="community-body">
                ${captionBlock(caption)}
                ${tagsBlock(post, caption.hashtags)}
                ${commentsBlock(post)}
            </div>
            ${commentForm(post)}
        `;
        return card;
    }

    function renderPosts() {
        const grid = el("communityGrid");
        if (!grid) {
            return;
        }
        if (captionObserver) {
            captionObserver.disconnect();
        }
        grid.replaceChildren();
        if (!posts.length) {
            const nearHint = rank === "near"
                ? `No posts within ${api.NEAR_MILES} miles yet. Be the first to share a bed, flock, or harvest.`
                : "No posts yet. Be the first to share a bed, flock, or harvest.";
            renderEmpty("No community posts yet", nearHint);
            return;
        }
        posts.forEach((post) => grid.appendChild(postCard(post)));
        bindMediaFrames(grid);
        grid.querySelectorAll(".community-caption").forEach((caption) => {
            syncCaptionToggle(caption);
            if (captionObserver) {
                captionObserver.observe(caption);
            }
        });
    }

    function syncCaptionToggle(caption) {
        const button = caption.nextElementSibling;
        if (!button || !button.matches("[data-caption-toggle]")) {
            return;
        }
        const open = caption.classList.contains("is-open");
        const clipped = !open && caption.scrollHeight > caption.clientHeight + 1;
        button.hidden = !open && !clipped;
        caption.classList.toggle("is-clipped", clipped);
    }

    function toggleCaption(button) {
        const caption = button.previousElementSibling;
        const open = caption.classList.toggle("is-open");
        button.setAttribute("aria-expanded", open ? "true" : "false");
        button.textContent = open ? "Show less" : "Show more";
    }

    function applyMediaShape(frame, width, height) {
        if (!frame || !width || !height) {
            return;
        }
        frame.style.setProperty("--media-ratio", String(width / height));
        const card = frame.closest(".community-card");
        if (card) {
            card.classList.toggle("is-tall", width < height);
        }
    }

    function bindMediaFrames(grid) {
        grid.querySelectorAll(".community-photo img").forEach((image) => {
            const fit = () => applyMediaShape(image.closest(".community-photo"), image.naturalWidth, image.naturalHeight);
            if (image.naturalWidth) {
                fit();
            } else {
                image.addEventListener("load", fit, { once: true });
            }
        });
        grid.querySelectorAll(".community-photo video").forEach((video) => {
            const fit = () => applyMediaShape(video.closest(".community-photo"), video.videoWidth, video.videoHeight);
            if (video.videoWidth) {
                fit();
            } else {
                video.addEventListener("loadedmetadata", fit, { once: true });
            }
        });
    }

    function pauseFeedVideos(except) {
        document.querySelectorAll(".community-photo video").forEach((video) => {
            if (video !== except) {
                video.pause();
            }
        });
    }

    function playWithSound(video) {
        video.muted = false;
        video.play().catch(() => {
            video.muted = true;
            return video.play();
        }).catch(() => {
            setStatus("That video could not be played.", true);
        });
    }

    function closeViewer() {
        const dialog = el("communityViewer");
        const viewerVideo = el("communityViewerVideo");
        if (viewerVideo) {
            viewerVideo.pause();
            viewerVideo.removeAttribute("src");
            viewerVideo.load();
        }
        if (dialog && dialog.open) {
            dialog.close();
        }
    }

    function openViewer(sourceVideo) {
        const dialog = el("communityViewer");
        const viewerVideo = el("communityViewerVideo");
        if (!dialog || !viewerVideo || !sourceVideo || !sourceVideo.currentSrc && !sourceVideo.src) {
            return;
        }
        pauseFeedVideos();
        viewerVideo.src = sourceVideo.currentSrc || sourceVideo.src;
        if (!dialog.open) {
            dialog.showModal();
        }
        playWithSound(viewerVideo);
    }

    function playInPost(video) {
        pauseFeedVideos(video);
        video.controls = true;
        video.closest(".community-photo").classList.add("is-playing");
        playWithSound(video);
        video.focus();
    }

    function startVideo(frame) {
        const video = frame.querySelector("video");
        if (!video || video.controls) {
            return;
        }
        if (phoneLayout.matches) {
            openViewer(video);
        } else {
            playInPost(video);
        }
    }

    function fetchFeed() {
        return api.list({
            rank: rank,
            lat: viewer.lat,
            lng: viewer.lng,
            zip: viewer.zip,
        });
    }

    async function loadFeed() {
        const title = el("communityHeading");
        if (title) {
            title.textContent = RANK_TITLES[rank] || RANK_TITLES.near;
        }
        setStatus("Loading posts…", false);
        try {
            const data = await fetchFeed();
            posts = Array.isArray(data.posts) ? data.posts : [];
            setStatus("", false);
            renderPosts();
            setPlaceHint(Boolean(data.locationNeeded) && rank === "near");
        } catch (err) {
            posts = [];
            setPlaceHint(false);
            renderEmpty(
                "No community posts yet",
                "Be the first to share a bed, flock, or harvest. Sign in, then use Share your post."
            );
            const message = err.message || "";
            if (message && !/not found/i.test(message)) {
                setStatus(message, true);
            } else {
                setStatus("", false);
            }
        }
    }

    async function refreshComments(postId) {
        const data = await fetchFeed();
        const post = (Array.isArray(data.posts) ? data.posts : []).find((row) => row.id === postId);
        const card = el("communityGrid").querySelector(`[data-post-id="${postId}"]`);
        if (!post || !card) {
            await loadFeed();
            return;
        }
        posts = posts.map((row) => (row.id === postId ? post : row));
        card.querySelector(".community-comments").outerHTML = commentsBlock(post);
        card.querySelector("[data-toggle-comments]").textContent = commentCountLabel(post);
    }

    function setRank(next) {
        rank = next;
        document.querySelectorAll("[data-community-rank]").forEach((button) => {
            const on = button.getAttribute("data-community-rank") === rank;
            button.classList.toggle("is-on", on);
            button.setAttribute("aria-pressed", on ? "true" : "false");
        });
        loadFeed();
    }

    function openComposer() {
        if (!requireSignIn("share a post")) {
            return;
        }
        const dialog = el("communityComposer");
        if (dialog && typeof dialog.showModal === "function") {
            dialog.showModal();
        }
    }

    function closeComposer() {
        const dialog = el("communityComposer");
        if (dialog && dialog.open) {
            dialog.close();
        }
    }

    function selectedType() {
        const checked = document.querySelector("input[name=\"communityPostType\"]:checked");
        return (checked && checked.value) || "text";
    }

    function setComposerStatus(message, isError) {
        const status = el("communityComposerStatus");
        if (!status) {
            return;
        }
        status.textContent = message || "";
        status.classList.toggle("is-error", Boolean(isError));
    }

    function setPostEnabled(enabled) {
        const submit = el("communityComposerSubmit");
        if (submit) {
            submit.disabled = !enabled;
        }
    }

    function pickedFile() {
        const file = el("communityFile");
        return file && file.files && file.files[0] ? file.files[0] : null;
    }

    async function checkPickedFile() {
        const type = selectedType();
        if (type === "text") {
            setComposerStatus("", false);
            setPostEnabled(true);
            return true;
        }
        const file = pickedFile();
        if (!file) {
            setComposerStatus("", false);
            setPostEnabled(true);
            return true;
        }
        try {
            const result = await api.validateMedia(type, file);
            setComposerStatus(result.message || "", false);
            setPostEnabled(true);
            return true;
        } catch (err) {
            setComposerStatus(err.message || "That file cannot be posted.", true);
            setPostEnabled(false);
            return false;
        }
    }

    function syncComposerType() {
        const type = selectedType();
        const fileWrap = el("communityFileWrap");
        const file = el("communityFile");
        const hint = el("communityFileHint");
        if (fileWrap) {
            fileWrap.hidden = type === "text";
        }
        if (file) {
            file.required = type !== "text";
            file.accept = type === "video" ? "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" : "image/*";
            file.value = "";
        }
        if (hint) {
            hint.textContent = type === "video"
                ? "Videos up to 50 MB and 60 seconds."
                : "Photos up to 12 MB.";
        }
        setComposerStatus("", false);
        setPostEnabled(true);
    }

    async function submitComposer(event) {
        event.preventDefault();
        if (!requireSignIn("share a post")) {
            return;
        }
        const type = selectedType();
        const fileOk = await checkPickedFile();
        if (!fileOk) {
            return;
        }
        const caption = el("communityCaption");
        const tags = el("communityTags");
        const file = el("communityFile");
        setComposerStatus("Posting…", false);
        setPostEnabled(false);
        try {
            await api.create({
                type: type,
                caption: caption ? caption.value : "",
                tags: tags && tags.value
                    ? tags.value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean).slice(0, 6)
                    : [],
                zipCode: viewer.zip,
                lat: viewer.lat,
                lng: viewer.lng,
                file: pickedFile(),
            });
            if (caption) {
                caption.value = "";
            }
            if (tags) {
                tags.value = "";
            }
            if (file) {
                file.value = "";
            }
            closeComposer();
            setComposerStatus("", false);
            setStatus("Posted to the community feed.", false);
            await loadFeed();
        } catch (err) {
            setComposerStatus(err.message || "Could not post.", true);
        } finally {
            setPostEnabled(true);
        }
    }

    async function onGridClick(event) {
        const videoFrame = event.target.closest(".community-photo--video");
        if (videoFrame) {
            startVideo(videoFrame);
            return;
        }
        const captionToggle = event.target.closest("[data-caption-toggle]");
        if (captionToggle) {
            toggleCaption(captionToggle);
            return;
        }
        const likeBtn = event.target.closest("[data-like]");
        if (likeBtn) {
            if (!requireSignIn("like a post")) {
                return;
            }
            const id = likeBtn.getAttribute("data-like");
            const next = likeBtn.getAttribute("aria-pressed") !== "true";
            try {
                const data = await api.like(id, next);
                const post = posts.find((row) => row.id === id);
                if (post) {
                    post.liked = Boolean(data.liked);
                    post.likeCount = Number(data.likeCount) || 0;
                    post.likedBy = Array.isArray(data.likedBy) ? data.likedBy : post.likedBy;
                    const card = likeBtn.closest(".community-card");
                    likeBtn.closest(".community-like-wrap").outerHTML = likeControl(post, post.liked);
                    card.querySelector("[data-like]").focus();
                }
            } catch (err) {
                setStatus(err.message || "Could not like that post.", true);
            }
            return;
        }
        const deleteBtn = event.target.closest("[data-delete-post]");
        if (deleteBtn) {
            if (!requireSignIn("delete a post")) {
                return;
            }
            const id = deleteBtn.getAttribute("data-delete-post");
            if (!window.confirm("Delete this post? This cannot be undone.")) {
                return;
            }
            try {
                await api.deletePost(id);
                posts = posts.filter((row) => row.id !== id);
                renderPosts();
                setStatus("Post deleted.", false);
            } catch (err) {
                setStatus(err.message || "Could not delete that post.", true);
            }
            return;
        }
        const toggle = event.target.closest("[data-toggle-comments]");
        if (toggle) {
            const card = toggle.closest(".community-card");
            const form = card.querySelector(".community-comment-form");
            const alwaysOpen = !card.classList.contains("is-comments-open") && getComputedStyle(form).display !== "none";
            if (alwaysOpen) {
                form.querySelector("input").focus();
            } else {
                card.classList.toggle("is-comments-open");
            }
            return;
        }
        const reportPost = event.target.closest("[data-report-post]");
        if (reportPost) {
            if (!requireSignIn("report a post")) {
                return;
            }
            try {
                await api.reportPost(reportPost.getAttribute("data-report-post"));
                setStatus("Thanks. We received the report.", false);
            } catch (err) {
                setStatus(err.message || "Could not send the report.", true);
            }
            return;
        }
        const reportComment = event.target.closest("[data-report-comment]");
        if (reportComment) {
            if (!requireSignIn("report a comment")) {
                return;
            }
            try {
                await api.reportComment(
                    reportComment.getAttribute("data-report-comment"),
                    reportComment.getAttribute("data-comment-id")
                );
                setStatus("Thanks. We received the report.", false);
            } catch (err) {
                setStatus(err.message || "Could not send the report.", true);
            }
        }
    }

    async function onGridSubmit(event) {
        const form = event.target.closest("[data-comment-form]");
        if (!form) {
            return;
        }
        event.preventDefault();
        if (!requireSignIn("comment")) {
            return;
        }
        const input = form.querySelector("input");
        const body = input ? input.value.trim() : "";
        if (!body) {
            return;
        }
        try {
            const postId = form.getAttribute("data-comment-form");
            await api.comment(postId, body);
            if (input) {
                input.value = "";
            }
            await refreshComments(postId);
        } catch (err) {
            setStatus(err.message || "Could not add that comment.", true);
        }
    }

    async function loadViewerPlace() {
        viewer.id = (global.AgriviaAuth && global.AgriviaAuth.getFarmUuid && global.AgriviaAuth.getFarmUuid()) || "";
        viewer.name = pickDisplayName(
            global.AgriviaAuth && global.AgriviaAuth.getName && global.AgriviaAuth.getName(),
            global.AgriviaAuth && global.AgriviaAuth.getEmail && global.AgriviaAuth.getEmail()
        );
        if (signedIn() && global.AgriviaFarmApi && global.AgriviaFarmApi.getPortfolio) {
            try {
                const portfolio = await global.AgriviaFarmApi.getPortfolio();
                viewer.zip = (portfolio && portfolio.profile && portfolio.profile.zipCode) || "";
                viewer.name = pickDisplayName(
                    portfolio && portfolio.profile && portfolio.profile.userName,
                    viewer.name
                );
            } catch (err) {
                viewer.zip = "";
            }
        }
        if (!navigator.geolocation) {
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) => {
                viewer.lat = position.coords.latitude;
                viewer.lng = position.coords.longitude;
                if (rank === "near") {
                    loadFeed();
                }
            },
            () => {},
            { maximumAge: 600000, timeout: 4000 }
        );
    }

    function bind() {
        if (!el("communityFeed")) {
            return;
        }
        document.querySelectorAll("[data-community-rank]").forEach((button) => {
            button.addEventListener("click", () => setRank(button.getAttribute("data-community-rank")));
        });
        document.querySelectorAll("[data-community-share]").forEach((button) => {
            button.addEventListener("click", openComposer);
        });
        const composer = el("communityComposerForm");
        if (composer) {
            composer.addEventListener("submit", submitComposer);
        }
        const cancel = el("communityComposerCancel");
        if (cancel) {
            cancel.addEventListener("click", closeComposer);
        }
        document.querySelectorAll("input[name=\"communityPostType\"]").forEach((input) => {
            input.addEventListener("change", syncComposerType);
        });
        const fileInput = el("communityFile");
        if (fileInput) {
            fileInput.addEventListener("change", checkPickedFile);
        }
        const caption = el("communityCaption");
        const count = el("communityCaptionCount");
        if (caption && count) {
            const updateCount = () => {
                count.textContent = `${caption.value.length} / ${api.MAX_CAPTION}`;
            };
            caption.addEventListener("input", updateCount);
            updateCount();
        }
        const grid = el("communityGrid");
        if (grid) {
            grid.addEventListener("click", onGridClick);
            grid.addEventListener("submit", onGridSubmit);
        }
        const viewer = el("communityViewer");
        const viewerClose = el("communityViewerClose");
        if (viewerClose) {
            viewerClose.addEventListener("click", closeViewer);
        }
        if (viewer) {
            viewer.addEventListener("click", (event) => {
                if (event.target === viewer) {
                    closeViewer();
                }
            });
            viewer.addEventListener("close", () => {
                const viewerVideo = el("communityViewerVideo");
                if (viewerVideo) {
                    viewerVideo.pause();
                }
            });
        }
        syncComposerType();
        loadViewerPlace().then(() => loadFeed());
        global.addEventListener("agrivia-auth-changed", () => {
            loadViewerPlace().then(() => loadFeed());
        });
        global.addEventListener("agrivia-farm-changed", (event) => {
            const profile = event && event.detail && event.detail.snapshot && event.detail.snapshot.profile;
            const next = profile && String(profile.userName || "").trim();
            if (!next || next === viewer.name) {
                return;
            }
            viewer.name = next;
            if (posts.length) {
                renderPosts();
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bind);
    } else {
        bind();
    }
})(window);
