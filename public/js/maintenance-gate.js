// Website maintenance gate.
//
// The switch that turns maintenance on lives in the admin dashboard, but the
// page it is meant to hold is reached through js/auth-check.js, which redirects
// every signed-out visitor to auth.html before the app's own settings code can
// run. This gate is therefore loaded ahead of that redirect and owns the whole
// decision: read the server, hold the visitor on the maintenance page, and lift
// it as soon as the switch is turned off - without a reload.
//
// It lives in its own file rather than in the app's inline settings block
// because those run after this decision point, and because the overlay has to
// survive the app and the auth page both replacing large parts of the DOM.
(function () {
    'use strict';

    if (/^\/root\/portal(?:\/|$)/i.test(window.location.pathname)) return;

    var API = '/api/fund/settings/maintenance';
    var POLL_MS = 5000;
    var overlay = null;
    var observer = null;
    var state = false;
    var checking = false;

    // Fail open until the first successful read, but retain the last known
    // state if a later poll fails.
    function fetchState() {
        return fetch(API, { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) {
                if (!r.ok) throw new Error('Maintenance status request failed.');
                return r.json();
            })
            .then(function (j) {
                if (!j || j.success !== true || typeof j.maintenanceMode !== 'boolean') {
                    throw new Error('Maintenance status response was invalid.');
                }
                return j.maintenanceMode;
            })
            .catch(function (error) {
                console.error('Could not read website maintenance status:', error);
                return null;
            });
    }

    function paint() {
        if (!state) {
            if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
            overlay = null;
            if (observer) {
                observer.disconnect();
                observer = null;
            }
            return;
        }
        if (overlay) return;
        if (!document.body) {
            // Called from <head> before there is anything to cover. The DOM
            // listener below re-runs this as soon as there is.
            document.addEventListener('DOMContentLoaded', paint, { once: true });
            return;
        }
        overlay = document.createElement('div');
        overlay.id = 'maintenanceOverlay';
        overlay.setAttribute('role', 'alert');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;'
            + 'display:flex;justify-content:center;align-items:center;'
            + 'min-height:100vh;overflow:auto;'
            + 'background:linear-gradient(135deg,#0B1020 0%,#1a1f3a 100%);'
            + 'color:#fff;text-align:center;padding:20px;';
        overlay.innerHTML = '<div>'
            + '<div style="font-size:5rem;margin-bottom:20px;">\uD83D\uDD27</div>'
            + '<h1 style="font-size:2.5rem;margin-bottom:15px;color:#FFD700;">Under Maintenance</h1>'
            + '<p style="font-size:1.2rem;color:#999;margin-bottom:30px;">'
            + "We&#39;re currently performing scheduled maintenance.<br>We&#39;ll be back shortly!</p>"
            + '<div style="font-size:0.9rem;color:#666;"><p>Thank you for your patience.</p></div>'
            + '</div>';
        document.documentElement.appendChild(overlay);
        // A re-render that wipes the overlay must not uncover the site, so the
        // same fact is re-asserted whenever the app replaces large parts of the DOM.
        try {
            if (!observer) observer = new MutationObserver(function () {
                if (state && !document.getElementById('maintenanceOverlay')) {
                    var was = overlay;
                    overlay = null;
                    if (was) was.remove();
                    paint();
                }
            });
            observer.observe(document.documentElement, { childList: true, subtree: true });
        } catch (e) { /* polling still covers it */ }
    }

    function check() {
        if (checking) return Promise.resolve(state);
        checking = true;
        return fetchState().then(function (on) {
            checking = false;
            if (on === null) return state;
            if (on !== state) {
                state = on;
                paint();
            } else if (on) {
                // Re-assert in case something removed it while already on.
                paint();
            }
            return state;
        });
    }

    function isOn() { return state; }

    // The backstop that makes the page come back on its own once root flips the
    // switch, so nobody is left staring at maintenance after it was turned off.
    setInterval(function () {
        if (!document.hidden) check();
    }, POLL_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) check();
    });

    window.maintenanceGate = { check: check, isOn: isOn, show: function () { state = true; paint(); },
        hide: function () { state = false; paint(); } };

    // Warm the state immediately so callers that gate on it do not pay a
    // second round trip, and so a signed-in visitor is held without a flash.
    check();
})();
