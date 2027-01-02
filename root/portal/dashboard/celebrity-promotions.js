(() => {
    const API = '/api/admin/celebrity-promotions';
    let records = [];
    let media = [];
    let editingId = null;
    let audioPreview = null;
    let previewTimer = null;
    let previewIndex = 0;

    const byId = id => document.getElementById(id);
    const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);

    async function request(url, options) {
        const response = await fetch(url, { credentials: 'same-origin', ...options });
        let result;
        try {
            result = await response.json();
        } catch (error) {
            throw new Error(`Unexpected server response (HTTP ${response.status}).`);
        }
        if (!response.ok || !result.success) {
            throw new Error(result.error || result.message || `Request failed (HTTP ${response.status}).`);
        }
        return result;
    }

    function setStatus(message, isError) {
        const status = byId('celebrityFormStatus');
        status.textContent = message;
        status.style.color = isError ? '#fca5a5' : '#cbd5e1';
    }

    function validUrl(value) {
        if (value.startsWith('/') && !value.startsWith('//')) return true;
        try {
            const url = new URL(value);
            return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
        } catch (error) {
            return false;
        }
    }

    async function upload(file) {
        const response = await request(`${API}/upload`, {
            method: 'POST',
            headers: { 'Content-Type': file.type },
            body: file
        });
        return response;
    }

    function renderMedia() {
        const container = byId('celebrityMediaList');
        if (!media.length) {
            container.textContent = 'No media added.';
            renderPreview();
            return;
        }
        container.innerHTML = `<div class="celebrity-media-items">${media.map((item, index) =>
            `<span class="celebrity-media-item">${escapeHtml(item.kind === 'video' ? '🎬 Video' : '🖼 Image')} · ${escapeHtml(item.url)} <button type="button" data-remove-media="${index}" aria-label="Remove media ${index + 1}">×</button></span>`
        ).join('')}</div>`;
        renderPreview();
    }

    async function uploadMediaFiles() {
        const input = byId('celebrityMediaFiles');
        const files = Array.from(input.files || []);
        if (!files.length) return;
        if (media.length + files.length > 12) {
            setStatus('A broadcast can contain up to 12 media slides.', true);
            input.value = '';
            return;
        }
        for (const file of files) {
            if (!/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm))$/.test(file.type)) {
                setStatus(`Unsupported media format: ${file.name}`, true);
                input.value = '';
                return;
            }
            const sizeLimit = file.type.startsWith('video/') ? 25 : 10;
            if (file.size > sizeLimit * 1024 * 1024) {
                setStatus(`${file.name} is larger than ${sizeLimit} MB.`, true);
                input.value = '';
                return;
            }
        }
        input.disabled = true;
        try {
            for (const file of files) {
                setStatus(`Uploading ${file.name}…`);
                const saved = await upload(file);
                media.push({ url: saved.url, kind: saved.kind });
            }
            setStatus(`${files.length} media slide${files.length === 1 ? '' : 's'} uploaded.`);
            renderMedia();
        } catch (error) {
            setStatus(error.message, true);
        } finally {
            input.value = '';
            input.disabled = false;
        }
    }

    async function uploadAudioFile() {
        const input = byId('celebrityAudioFile');
        const file = input.files && input.files[0];
        if (!file) return;
        if (!['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/x-pn-wav', 'audio/ogg'].includes(file.type) ||
            file.size > 10 * 1024 * 1024) {
            setStatus('Choose an MP3, WAV, or OGG audio file up to 10 MB.', true);
            input.value = '';
            return;
        }
        input.disabled = true;
        try {
            const saved = await upload(file);
            byId('celebrityAudioUrl').value = saved.url;
            setStatus('Audio uploaded.');
        } catch (error) {
            setStatus(error.message, true);
        } finally {
            input.value = '';
            input.disabled = false;
        }
    }

    function addMediaUrl() {
        const input = byId('celebrityMediaUrl');
        const url = input.value.trim();
        if (!validUrl(url)) {
            setStatus('Enter an image, GIF, or video URL using HTTP(S) or a site-relative path.', true);
            return;
        }
        if (media.length >= 12) {
            setStatus('A broadcast can contain up to 12 media slides.', true);
            return;
        }
        const video = /\.(mp4|webm)(?:$|[?#])/i.test(url);
        media.push({ url, kind: video ? 'video' : 'image' });
        input.value = '';
        renderMedia();
        setStatus('Media slide added.');
    }

    function localDateValue(value) {
        if (!value) return '';
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return '';
        const offset = date.getTimezoneOffset() * 60000;
        return new Date(date.getTime() - offset).toISOString().slice(0, 16);
    }

    function dateValue(value) {
        return value ? new Date(value).toISOString() : null;
    }

    function collectPayload() {
        const audioUrl = byId('celebrityAudioUrl').value.trim();
        if (audioUrl && !validUrl(audioUrl)) throw new Error('Enter a valid audio URL.');
        const trigger = byId('celebrityTrigger').value;
        const unit = byId('celebrityIntervalUnit').value;
        const maxInterval = unit === 'hours' ? 168 : 10080;
        const interval = Math.min(maxInterval, Math.max(1, Number(byId('celebrityInterval').value) || 4));
        const intervalMinutes = interval * (unit === 'hours' ? 60 : 1);
        return {
            name: byId('celebrityName').value.trim(),
            enabled: byId('celebrityEnabled').checked,
            settings: {
                slides: media,
                audio_url: audioUrl,
                headline: byId('celebrityHeadline').value.trim(),
                message: byId('celebrityMessage').value.trim(),
                text_size: byId('celebrityTextSize').value,
                custom_scale: Number(byId('celebrityCustomScale').value) || 1,
                text_position: byId('celebrityTextPosition').value,
                text_color: byId('celebrityTextColor').value,
                text_animation: byId('celebrityTextAnimation').value,
                duration_seconds: Number(byId('celebrityDuration').value),
                trigger_mode: trigger,
                interval_minutes: intervalMinutes,
                transition_seconds: Number(byId('celebrityTransition').value),
                audio_volume: Number(byId('celebrityVolume').value),
                audio_fade_out: Number(byId('celebrityFadeOut').value),
                tint_color: byId('celebrityTintColor').value,
                tint_opacity: Number(byId('celebrityTintOpacity').value),
                particles: byId('celebrityParticles').checked,
                video_audio: byId('celebrityVideoAudio').checked,
                audio_loop: byId('celebrityAudioLoop').checked,
                starts_at: dateValue(byId('celebrityStartsAt').value),
                ends_at: dateValue(byId('celebrityEndsAt').value)
            }
        };
    }

    async function save() {
        const button = byId('celebritySave');
        button.disabled = true;
        try {
            const payload = collectPayload();
            if (!payload.settings.slides.length &&
                !payload.settings.headline &&
                !payload.settings.message &&
                !payload.settings.audio_url) {
                throw new Error('Add at least one media slide, headline, message, or audio track before publishing.');
            }
            const result = await request(editingId ? `${API}/${encodeURIComponent(editingId)}` : API, {
                method: editingId ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            setStatus(editingId
                ? 'Broadcast saved. It is published while Enabled is on and its schedule is active.'
                : `Broadcast published (#${result.id}). It will show for the selected trigger.`);
            clearForm();
            await load();
        } catch (error) {
            setStatus(error.message, true);
        } finally {
            button.disabled = false;
        }
    }

    function fillForm(record) {
        const settings = record.settings || {};
        editingId = record.id;
        media = Array.isArray(settings.slides) ? settings.slides.map(item => ({ ...item })) : [];
        byId('celebrityName').value = record.name || '';
        byId('celebrityEnabled').checked = Boolean(record.enabled);
        byId('celebrityAudioUrl').value = settings.audio_url || '';
        byId('celebrityHeadline').value = settings.headline || '';
        byId('celebrityMessage').value = settings.message || '';
        byId('celebrityTextSize').value = settings.text_size || 'medium';
        byId('celebrityCustomScale').value = settings.custom_scale || 1;
        byId('celebrityTextPosition').value = settings.text_position || 'center';
        byId('celebrityTextColor').value = settings.text_color || '#ffffff';
        byId('celebrityTextAnimation').value = settings.text_animation || 'rise';
        byId('celebrityDuration').value = settings.duration_seconds || 12;
        byId('celebrityTrigger').value = settings.trigger_mode || record.trigger_mode || 'login';
        const intervalMinutes = Number(settings.interval_minutes) || 240;
        const inHours = intervalMinutes % 60 === 0;
        byId('celebrityIntervalUnit').value = inHours ? 'hours' : 'minutes';
        byId('celebrityInterval').value = inHours ? intervalMinutes / 60 : intervalMinutes;
        byId('celebrityStartsAt').value = localDateValue(settings.starts_at || record.starts_at);
        byId('celebrityEndsAt').value = localDateValue(settings.ends_at || record.ends_at);
        byId('celebrityTransition').value = settings.transition_seconds || .8;
        byId('celebrityVolume').value = settings.audio_volume == null ? .7 : settings.audio_volume;
        byId('celebrityFadeOut').value = settings.audio_fade_out || 0;
        byId('celebrityTintColor').value = settings.tint_color || '#d4a017';
        byId('celebrityTintOpacity').value = settings.tint_opacity || 0;
        byId('celebrityParticles').checked = settings.particles === true;
        byId('celebrityVideoAudio').checked = settings.video_audio === true;
        byId('celebrityAudioLoop').checked = settings.audio_loop === true;
        byId('celebrityCancelEdit').hidden = false;
        byId('celebritySave').textContent = 'Save & publish changes';
        byId('celebrityFormTitle').textContent = 'Edit broadcast';
        syncRangeLabels();
        renderMedia();
        byId('celebrityName').focus();
    }

    function clearForm() {
        stopAudioPreview();
        editingId = null;
        media = [];
        byId('celebrityName').value = '';
        byId('celebrityEnabled').checked = true;
        byId('celebrityMediaUrl').value = '';
        byId('celebrityAudioFile').value = '';
        byId('celebrityAudioUrl').value = '';
        byId('celebrityHeadline').value = '';
        byId('celebrityMessage').value = '';
        byId('celebrityTextSize').value = 'medium';
        byId('celebrityCustomScale').value = 1;
        byId('celebrityTextPosition').value = 'center';
        byId('celebrityTextColor').value = '#ffffff';
        byId('celebrityTextAnimation').value = 'rise';
        byId('celebrityDuration').value = 12;
        byId('celebrityTrigger').value = 'login';
        byId('celebrityInterval').value = 4;
        byId('celebrityIntervalUnit').value = 'hours';
        byId('celebrityStartsAt').value = '';
        byId('celebrityEndsAt').value = '';
        byId('celebrityTransition').value = .8;
        byId('celebrityVolume').value = .7;
        byId('celebrityFadeOut').value = 2;
        byId('celebrityTintColor').value = '#d4a017';
        byId('celebrityTintOpacity').value = 8;
        byId('celebrityParticles').checked = false;
        byId('celebrityVideoAudio').checked = false;
        byId('celebrityAudioLoop').checked = false;
        byId('celebrityCancelEdit').hidden = true;
        byId('celebritySave').textContent = 'Save & publish';
        byId('celebrityFormTitle').textContent = 'Create a broadcast';
        syncRangeLabels();
        renderMedia();
        setStatus('');
    }

    function renderList() {
        const container = byId('celebrityBroadcastList');
        if (!records.length) {
            container.textContent = 'No broadcasts have been created.';
            return;
        }
        container.innerHTML = `<div class="table-container"><table class="data-table">
            <thead><tr><th>Name</th><th>Trigger</th><th>Schedule</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>${records.map(record => `<tr>
                <td>${escapeHtml(record.name)}</td>
                <td>${escapeHtml(record.trigger_mode)}</td>
                <td>${escapeHtml(record.starts_at ? new Date(record.starts_at).toLocaleString() : 'No start')} – ${escapeHtml(record.ends_at ? new Date(record.ends_at).toLocaleString() : 'No end')}</td>
                <td>${record.enabled ? 'Enabled' : 'Disabled'}</td>
                <td>
                    <button type="button" class="btn-small" data-action="edit" data-id="${escapeHtml(record.id)}">Edit</button>
                    <button type="button" class="btn-small" data-action="toggle" data-id="${escapeHtml(record.id)}">${record.enabled ? 'Disable' : 'Enable'}</button>
                    <button type="button" class="btn-small" data-action="delete" data-id="${escapeHtml(record.id)}">Delete</button>
                </td>
            </tr>`).join('')}</tbody></table></div>`;
    }

    async function load() {
        const container = byId('celebrityBroadcastList');
        try {
            const result = await request(API, { cache: 'no-store' });
            records = result.data;
            renderList();
        } catch (error) {
            container.textContent = `Could not load broadcasts: ${error.message}`;
        }
    }

    async function performListAction(action, id) {
        const record = records.find(item => String(item.id) === id);
        if (!record) return;
        try {
            if (action === 'edit') {
                fillForm(record);
                return;
            }
            if (action === 'delete') {
                if (!window.confirm(`Delete "${record.name}"?`)) return;
                await request(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
            } else if (action === 'toggle') {
                const payload = { name: record.name, enabled: !record.enabled, settings: record.settings };
                await request(`${API}/${encodeURIComponent(id)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
            }
            await load();
        } catch (error) {
            setStatus(error.message, true);
        }
    }

    function syncRangeLabels() {
        byId('celebrityVolumeLabel').textContent = `${Math.round(Number(byId('celebrityVolume').value) * 100)}%`;
        byId('celebrityTintLabel').textContent = `${byId('celebrityTintOpacity').value}%`;
    }

    function renderPreview() {
        const frame = byId('celebrityPreviewFrame');
        const mediaContainer = byId('celebrityPreviewMedia');
        const tint = byId('celebrityPreviewTint');
        const copy = byId('celebrityPreviewText');
        const item = media[previewIndex % Math.max(media.length, 1)];
        mediaContainer.replaceChildren();
        if (item && validUrl(item.url)) {
            const element = document.createElement(item.kind === 'video' ? 'video' : 'img');
            element.src = item.url;
            if (item.kind === 'video') {
                element.muted = !byId('celebrityVideoAudio').checked;
                element.volume = Number(byId('celebrityVolume').value);
                element.loop = true;
                element.playsInline = true;
                element.autoplay = true;
                element.play().catch(() => {});
            } else {
                element.alt = '';
            }
            mediaContainer.appendChild(element);
        }
        tint.style.backgroundColor = byId('celebrityTintColor').value;
        tint.style.opacity = String(Number(byId('celebrityTintOpacity').value) / 100);
        copy.style.color = byId('celebrityTextColor').value;
        copy.dataset.position = byId('celebrityTextPosition').value;
        copy.className = `celebrity-preview-copy celebrity-text-${byId('celebrityTextAnimation').value}`;
        const size = byId('celebrityTextSize').value;
        const baseSize = size === 'small' ? 14 : size === 'large' ? 30 : 22;
        copy.style.fontSize = `${baseSize * (size === 'custom' ? Number(byId('celebrityCustomScale').value) || 1 : 1)}px`;
        copy.querySelector('strong').textContent = byId('celebrityHeadline').value || 'Headline preview';
        copy.querySelector('span').textContent = byId('celebrityMessage').value || 'Message preview';
        if (previewTimer) clearInterval(previewTimer);
        if (media.length > 1) {
            previewTimer = setInterval(() => {
                previewIndex = (previewIndex + 1) % media.length;
                renderPreview();
            }, 3500);
        }
        frame.setAttribute('aria-label', item ? `Previewing ${item.kind} slide` : 'Empty celebration preview');
    }

    function stopAudioPreview() {
        if (audioPreview) {
            audioPreview.pause();
            audioPreview.currentTime = 0;
            audioPreview = null;
        }
        byId('celebrityPreviewMute').disabled = true;
        byId('celebrityPreviewMute').textContent = 'Mute';
    }

    async function playAudioPreview() {
        const url = byId('celebrityAudioUrl').value.trim();
        if (!url || !validUrl(url)) {
            setStatus('Upload or enter an audio URL to preview sound.', true);
            return;
        }
        stopAudioPreview();
        audioPreview = new Audio(url);
        audioPreview.loop = byId('celebrityAudioLoop').checked;
        audioPreview.volume = Number(byId('celebrityVolume').value);
        audioPreview.muted = false;
        try {
            await audioPreview.play();
            byId('celebrityPreviewMute').disabled = false;
            byId('celebrityPreviewMute').textContent = 'Mute';
            setStatus('Audio preview is playing.');
        } catch (error) {
            setStatus('The browser blocked audio preview. Use the play control to allow sound.', true);
        }
    }

    function init() {
        byId('celebrityMediaFiles').addEventListener('change', uploadMediaFiles);
        byId('celebrityAudioFile').addEventListener('change', uploadAudioFile);
        byId('celebrityAddMediaUrl').addEventListener('click', addMediaUrl);
        byId('celebritySave').addEventListener('click', save);
        byId('celebrityCancelEdit').addEventListener('click', clearForm);
        byId('celebrityClear').addEventListener('click', clearForm);
        byId('celebrityBroadcastList').addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (button) performListAction(button.dataset.action, button.dataset.id);
        });
        byId('celebrityMediaList').addEventListener('click', event => {
            const button = event.target.closest('button[data-remove-media]');
            if (!button) return;
            media.splice(Number(button.dataset.removeMedia), 1);
            renderMedia();
        });
        byId('celebrityPreviewDesktop').addEventListener('click', () => {
            byId('celebrityPreviewFrame').classList.remove('mobile');
            byId('celebrityPreviewFrame').classList.add('desktop');
        });
        byId('celebrityPreviewMobile').addEventListener('click', () => {
            byId('celebrityPreviewFrame').classList.remove('desktop');
            byId('celebrityPreviewFrame').classList.add('mobile');
        });
        byId('celebrityPreviewSound').addEventListener('click', playAudioPreview);
        byId('celebrityPreviewMute').addEventListener('click', () => {
            if (!audioPreview) return;
            audioPreview.muted = !audioPreview.muted;
            byId('celebrityPreviewMute').textContent = audioPreview.muted ? 'Unmute' : 'Mute';
        });
        document.querySelectorAll('#celebrity-promotion-tab input, #celebrity-promotion-tab select')
            .forEach(control => control.addEventListener('input', () => {
                syncRangeLabels();
                if (audioPreview) audioPreview.volume = Number(byId('celebrityVolume').value);
                renderPreview();
            }));
        load();
        renderPreview();
    }

    window.addEventListener('DOMContentLoaded', init, { once: true });
})();
