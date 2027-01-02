(() => {
    const ENDPOINT = '/api/celebrity-promotions/active';
    const COOLDOWN_MINUTES = 60;
    let broadcasts = [];
    let initialized = false;
    let active = null;
    let overlay = null;
    let audio = null;
    let slideIndex = 0;
    let slideTimer = null;
    let dismissTimer = null;
    let closingTimer = null;
    let fadeTimer = null;
    let particleFrame = null;
    let layerIndex = 0;
    let previousBodyOverflow = '';
    let previousActiveElement = null;
    let pendingLogin = false;
    let muted = false;

    function currentUser() {
        for (const key of ['currentUser', 'kasaGamesUser']) {
            try {
                const value = JSON.parse(localStorage.getItem(key) || 'null');
                if (value && value.username) return value;
            } catch (error) {
                console.warn(`Could not read ${key} for celebration frequency checks.`, error);
            }
        }
        return null;
    }

    function identity() {
        const user = currentUser();
        return user && user.username
            ? String(user.username).trim().toLowerCase()
            : 'device';
    }

    function frequencyKey(broadcast) {
        return `celebrity-promotion:${broadcast.id}:${identity()}:last-shown`;
    }

    function wasRecentlyShown(broadcast, now) {
        let lastShown = 0;
        try {
            lastShown = Number(localStorage.getItem(frequencyKey(broadcast))) || 0;
        } catch (error) {
            console.warn('Could not read celebration frequency state.', error);
        }
        const settings = broadcast.settings || {};
        const configuredInterval = Math.max(1, Number(settings.interval_minutes) || 240) * 60000;
        const cooldown = settings.trigger_mode === 'recurring'
            ? configuredInterval
            : Math.max(COOLDOWN_MINUTES * 60000, (Number(settings.duration_seconds) || 12) * 1000);
        return lastShown > 0 && now - lastShown < cooldown;
    }

    function hasBroadcastContent(broadcast) {
        const settings = broadcast.settings || {};
        return (Array.isArray(settings.slides) && settings.slides.some(slide =>
            slide && typeof slide.url === 'string' && slide.url.trim()
        )) ||
            (typeof settings.headline === 'string' && settings.headline.trim()) ||
            (typeof settings.message === 'string' && settings.message.trim()) ||
            (typeof settings.audio_url === 'string' && settings.audio_url.trim());
    }

    function markShown(broadcast) {
        try {
            localStorage.setItem(frequencyKey(broadcast), String(Date.now()));
        } catch (error) {
            console.warn('Could not save celebration frequency state.', error);
        }
    }

    function createOverlay() {
        const root = document.createElement('section');
        root.id = 'celebrityBroadcastOverlay';
        root.hidden = true;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', 'Celebration announcement');
        root.innerHTML = `
            <div class="celebrity-broadcast-layers" aria-hidden="true">
                <div class="celebrity-broadcast-layer"></div>
                <div class="celebrity-broadcast-layer"></div>
            </div>
            <div class="celebrity-broadcast-tint" aria-hidden="true"></div>
            <canvas class="celebrity-broadcast-particles" aria-hidden="true"></canvas>
            <div class="celebrity-broadcast-copy" data-size="medium" data-position="center">
                <h2></h2><p></p>
            </div>
            <div class="celebrity-broadcast-controls">
                <button type="button" class="celebrity-play-sound" hidden>Tap to play sound</button>
                <button type="button" class="celebrity-mute" hidden aria-pressed="false">Mute</button>
                <button type="button" class="celebrity-dismiss" aria-label="Dismiss celebration">Skip</button>
            </div>`;
        document.body.appendChild(root);
        root.querySelector('.celebrity-dismiss').addEventListener('click', dismiss);
        root.querySelector('.celebrity-play-sound').addEventListener('click', enableSound);
        root.querySelector('.celebrity-mute').addEventListener('click', toggleMute);
        return root;
    }

    function showSoundControls(show, blocked) {
        if (!overlay) return;
        overlay.querySelector('.celebrity-play-sound').hidden = !show || !blocked;
        overlay.querySelector('.celebrity-mute').hidden = !show;
    }

    function renderSlide(index) {
        if (!active || !overlay) return;
        const slides = active.settings.slides || [];
        if (!slides.length) return;
        slideIndex = index % slides.length;
        const layers = overlay.querySelectorAll('.celebrity-broadcast-layer');
        const nextIndex = 1 - layerIndex;
        const nextLayer = layers[nextIndex];
        const oldLayer = layers[layerIndex];
        nextLayer.replaceChildren();
        const slide = slides[slideIndex];
        const media = document.createElement(slide.kind === 'video' ? 'video' : 'img');
        media.src = slide.url;
        if (slide.kind === 'video') {
            media.loop = true;
            media.playsInline = true;
            media.autoplay = true;
            media.muted = !active.settings.video_audio || muted;
            media.volume = Number(active.settings.audio_volume) || 0;
            media.addEventListener('error', () => console.error('Celebration video could not be loaded.'));
            const playPromise = media.play();
            if (playPromise && typeof playPromise.catch === 'function') {
                playPromise.then(() => {
                    if (active && active.settings.video_audio) showSoundControls(true, false);
                }).catch(() => {
                    if (active && active.settings.video_audio) showSoundControls(true, true);
                });
            }
        } else {
            media.alt = '';
            media.addEventListener('error', () => console.error('Celebration image could not be loaded.'));
        }
        nextLayer.appendChild(media);
        nextLayer.style.zIndex = '1';
        oldLayer.style.zIndex = '0';
        nextLayer.classList.add('is-active');
        oldLayer.classList.remove('is-active');
        const fade = Math.max(.1, Math.min(4, Number(active.settings.transition_seconds) || .8));
        overlay.style.setProperty('--celebrity-fade', `${fade}s`);
        window.setTimeout(() => oldLayer.replaceChildren(), fade * 1000 + 100);
        layerIndex = nextIndex;
    }

    function setOverlayText(broadcast) {
        const settings = broadcast.settings || {};
        const copy = overlay.querySelector('.celebrity-broadcast-copy');
        copy.querySelector('h2').textContent = settings.headline || '';
        copy.querySelector('p').textContent = settings.message || '';
        copy.dataset.size = settings.text_size || 'medium';
        copy.dataset.position = settings.text_position || 'center';
        copy.className = `celebrity-broadcast-copy celebrity-anim-${settings.text_animation || 'rise'}`;
        copy.style.setProperty('--celebrity-scale', String(Math.max(.5, Math.min(2.5, Number(settings.custom_scale) || 1))));
        copy.style.setProperty('--celebrity-text-color', /^#[0-9a-f]{6}$/i.test(settings.text_color || '')
            ? settings.text_color
            : '#ffffff');
        const tint = overlay.querySelector('.celebrity-broadcast-tint');
        const tintColor = /^#[0-9a-f]{6}$/i.test(settings.tint_color || '') ? settings.tint_color : '#d4a017';
        tint.style.backgroundColor = tintColor;
        tint.style.opacity = String(Math.max(0, Math.min(60, Number(settings.tint_opacity) || 0)) / 100);
    }

    function startAudio() {
        if (!active || !overlay) return;
        const settings = active.settings;
        const mediaHasSound = settings.video_audio &&
            (settings.slides || []).some(slide => slide.kind === 'video');
        if (settings.audio_url) {
            audio = new Audio(settings.audio_url);
            audio.volume = Math.max(0, Math.min(1, Number(settings.audio_volume) || 0));
            audio.loop = settings.audio_loop === true;
            audio.addEventListener('error', () => {
                console.error('Celebration audio could not be loaded.');
                showSoundControls(true, true);
            }, { once: true });
            audio.play().then(() => showSoundControls(true, false)).catch(() => showSoundControls(true, true));
        } else if (mediaHasSound) {
            const video = overlay.querySelector('.celebrity-broadcast-layer.is-active video');
            if (video) {
                video.muted = false;
                video.volume = Math.max(0, Math.min(1, Number(settings.audio_volume) || 0));
                video.play().then(() => showSoundControls(true, false)).catch(() => showSoundControls(true, true));
            }
        } else {
            showSoundControls(false);
        }
    }

    async function enableSound() {
        if (!active) return;
        muted = false;
        const settings = active.settings;
        const playButton = overlay.querySelector('.celebrity-play-sound');
        try {
            if (settings.audio_url) {
                if (!audio) {
                    audio = new Audio(settings.audio_url);
                    audio.loop = settings.audio_loop === true;
                }
                audio.volume = Math.max(0, Math.min(1, Number(settings.audio_volume) || 0));
                audio.muted = false;
                await audio.play();
            }
            overlay.querySelectorAll('video').forEach(video => {
                video.muted = !settings.video_audio;
                video.volume = Math.max(0, Math.min(1, Number(settings.audio_volume) || 0));
                if (settings.video_audio) video.play().catch(() => {});
            });
            playButton.textContent = 'Sound on';
            overlay.querySelector('.celebrity-mute').hidden = false;
            playButton.hidden = true;
            window.setTimeout(() => {
                if (playButton.isConnected) playButton.hidden = true;
            }, 1500);
        } catch (error) {
            console.warn('Celebration sound playback is still blocked by the browser.', error);
            playButton.textContent = 'Tap to play sound';
            showSoundControls(true);
        }
    }

    function toggleMute() {
        if (!overlay || !active) return;
        muted = !muted;
        if (audio) audio.muted = muted;
        overlay.querySelectorAll('video').forEach(video => {
            video.muted = muted || !active.settings.video_audio;
        });
        const button = overlay.querySelector('.celebrity-mute');
        button.textContent = muted ? 'Unmute' : 'Mute';
        button.setAttribute('aria-pressed', String(muted));
        if (muted) showSoundControls(true);
    }

    function startParticles() {
        if (!active || !active.settings.particles) return;
        const canvas = overlay.querySelector('.celebrity-broadcast-particles');
        const context = canvas.getContext('2d');
        if (!context) return;
        const particles = [];
        const resize = () => {
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(window.innerWidth * ratio);
            canvas.height = Math.round(window.innerHeight * ratio);
            canvas.style.width = `${window.innerWidth}px`;
            canvas.style.height = `${window.innerHeight}px`;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
        };
        resize();
        window.addEventListener('resize', resize);
        for (let index = 0; index < 45; index += 1) {
            particles.push({
                x: Math.random() * window.innerWidth,
                y: Math.random() * window.innerHeight,
                size: 1 + Math.random() * 3,
                speed: .3 + Math.random() * 1.2,
                hue: 35 + Math.random() * 45,
                phase: Math.random() * Math.PI * 2
            });
        }
        const draw = () => {
            if (!active || !overlay) return;
            context.clearRect(0, 0, window.innerWidth, window.innerHeight);
            particles.forEach(particle => {
                particle.y -= particle.speed;
                particle.phase += .04;
                if (particle.y < -5) {
                    particle.y = window.innerHeight + 5;
                    particle.x = Math.random() * window.innerWidth;
                }
                context.beginPath();
                context.fillStyle = `hsla(${particle.hue}, 100%, 65%, ${.45 + Math.sin(particle.phase) * .3})`;
                context.arc(particle.x + Math.sin(particle.phase) * 7, particle.y, particle.size, 0, Math.PI * 2);
                context.fill();
            });
            particleFrame = window.requestAnimationFrame(draw);
        };
        draw();
        overlay._removeParticleResize = () => window.removeEventListener('resize', resize);
    }

    function fadeOutAudio() {
        if (!active) return;
        const fadeSeconds = Math.max(0, Math.min(30, Number(active.settings.audio_fade_out) || 0));
        if (!fadeSeconds) return;
        const players = new WeakMap();
        const started = Date.now();
        fadeTimer = window.setInterval(() => {
            const progress = Math.min(1, (Date.now() - started) / (fadeSeconds * 1000));
            const currentPlayers = [
                ...(audio ? [audio] : []),
                ...(active && active.settings.video_audio && overlay
                    ? Array.from(overlay.querySelectorAll('video'))
                    : [])
            ];
            currentPlayers.forEach(player => {
                if (!players.has(player)) players.set(player, player.volume);
                if (!player.paused) player.volume = players.get(player) * (1 - progress);
            });
            if (progress >= 1) {
                window.clearInterval(fadeTimer);
                fadeTimer = null;
            }
        }, 100);
    }

    function cleanup() {
        window.clearTimeout(slideTimer);
        window.clearTimeout(dismissTimer);
        window.clearTimeout(closingTimer);
        window.clearInterval(fadeTimer);
        slideTimer = null;
        dismissTimer = null;
        closingTimer = null;
        fadeTimer = null;
        if (particleFrame) window.cancelAnimationFrame(particleFrame);
        particleFrame = null;
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            audio = null;
        }
        if (overlay) {
            overlay.querySelectorAll('video').forEach(video => {
                video.pause();
                video.removeAttribute('src');
                video.load();
            });
            if (overlay._removeParticleResize) overlay._removeParticleResize();
            overlay.remove();
            overlay = null;
        }
        document.body.style.overflow = previousBodyOverflow;
        if (previousActiveElement && previousActiveElement.isConnected) {
            previousActiveElement.focus({ preventScroll: true });
        }
        previousActiveElement = null;
        active = null;
        muted = false;
    }

    function dismiss() {
        if (!active || closingTimer) return;
        window.clearTimeout(dismissTimer);
        dismissTimer = null;
        if (overlay) overlay.classList.remove('is-visible');
        const fade = Math.max(.1, Math.min(4, Number(active.settings.transition_seconds) || .8));
        closingTimer = window.setTimeout(cleanup, fade * 1000);
    }

    function launch(broadcast) {
        if (active || !broadcast || !broadcast.settings || !Array.isArray(broadcast.settings.slides)) return;
        active = broadcast;
        muted = false;
        markShown(broadcast);
        previousBodyOverflow = document.body.style.overflow;
        previousActiveElement = document.activeElement;
        document.body.style.overflow = 'hidden';
        overlay = createOverlay();
        const duration = Math.max(1, Math.min(3600, Number(broadcast.settings.duration_seconds) || 12));
        overlay.style.setProperty('--celebrity-fade', `${Math.max(.1, Math.min(4, Number(broadcast.settings.transition_seconds) || .8))}s`);
        setOverlayText(broadcast);
        overlay.hidden = false;
        if (broadcast.settings.slides.length) {
            renderSlide(0);
        }
        startAudio();
        startParticles();
        window.requestAnimationFrame(() => overlay && overlay.classList.add('is-visible'));
        if (broadcast.settings.slides.length > 1) {
            slideTimer = window.setInterval(() => {
                if (active) renderSlide(slideIndex + 1);
            }, Math.max(2000, Math.floor((duration * 1000) / broadcast.settings.slides.length)));
        }
        const fadeDuration = Math.min(duration, Number(broadcast.settings.audio_fade_out) || 0);
        if (fadeDuration > 0) {
            window.setTimeout(fadeOutAudio, Math.max(0, (duration - fadeDuration) * 1000));
        }
        dismissTimer = window.setTimeout(dismiss, duration * 1000);
        overlay.querySelector('.celebrity-dismiss').focus({ preventScroll: true });
    }

    function trigger(mode) {
        if (active) return;
        const now = Date.now();
        const isLoggedIn = Boolean(currentUser()) || localStorage.getItem('isLoggedIn') === 'true';
        const candidate = broadcasts.find(broadcast => {
            const settings = broadcast.settings || {};
            if (settings.trigger_mode !== mode) return false;
            if (!hasBroadcastContent(broadcast)) return false;
            if (mode === 'login' && !isLoggedIn) return false;
            return !wasRecentlyShown(broadcast, now);
        });
        if (candidate) launch(candidate);
    }

    async function load(options) {
        const config = options && typeof options === 'object' ? options : {};
        const triggerOpen = config.triggerOpen === true;
        const triggerRecurring = config.triggerRecurring === true;
        const triggerLogin = config.triggerLogin === true;
        try {
            const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
            const result = await response.json();
            if (!response.ok || !result.success || !Array.isArray(result.data)) {
                throw new Error(result.error || `Celebration request failed (HTTP ${response.status}).`);
            }
            broadcasts = result.data;
            initialized = true;
            if (triggerOpen) trigger('open');
            if (triggerRecurring) trigger('recurring');
            if (triggerLogin || pendingLogin) trigger('login');
        } catch (error) {
            console.error('Could not load celebration broadcasts:', error);
        }
    }

    function handleLogin(event) {
        if (!event.detail || !event.detail.isLoggedIn) {
            pendingLogin = false;
            return;
        }
        pendingLogin = true;
        if (initialized) load({ triggerLogin: true });
    }

    function onKeyDown(event) {
        if (!active || !overlay) return;
        if (event.key === 'Escape') {
            dismiss();
            return;
        }
        if (event.key === 'Tab') {
            const controls = Array.from(overlay.querySelectorAll('button:not([hidden])'));
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    }

    function init() {
        window.addEventListener('authStateChanged', handleLogin);
        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') load({ triggerRecurring: true });
        });
        load({ triggerOpen: true, triggerRecurring: true, triggerLogin: true });
        window.setInterval(() => {
            if (document.visibilityState === 'visible') load({ triggerRecurring: true });
        }, 60000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
