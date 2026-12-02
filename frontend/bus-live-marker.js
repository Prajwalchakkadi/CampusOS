const activeAnimations = new Map();

function installBusStyles() {
    if (document.getElementById("campusos-live-bus-styles")) return;

    const style = document.createElement("style");
    style.id = "campusos-live-bus-styles";
    style.textContent = `
        .campusos-bus-marker {
            background: transparent;
            border: 0;
        }

        .campusos-bus-shell {
            position: relative;
            width: 56px;
            height: 56px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 2px solid #047857;
            border-radius: 50%;
            background: radial-gradient(circle at 35% 25%, #ffffff, #d1fae5 75%);
            box-shadow: 0 5px 12px rgba(0,0,0,.28);
            animation: campusBusFloat 1.5s ease-in-out infinite;
        }

        .campusos-bus-icon {
            display: inline-block;
            font-size: 34px;
            line-height: 1;
            transform-origin: center;
            transition: transform .35s ease;
            filter: drop-shadow(0 4px 3px rgba(0,0,0,.35));
            z-index: 2;
        }

        .campusos-bus-shadow {
            position: absolute;
            width: 27px;
            height: 7px;
            bottom: 5px;
            border-radius: 50%;
            background: rgba(0,0,0,.22);
            filter: blur(3px);
        }

        .campusos-bus-pulse {
            position: absolute;
            inset: -7px;
            border: 2px solid rgba(16,185,129,.7);
            border-radius: 50%;
            animation: campusBusPulse 1.8s ease-out infinite;
            pointer-events: none;
        }

        @keyframes campusBusFloat {
            0%,100% { transform: translateY(0); }
            50% { transform: translateY(-4px); }
        }

        @keyframes campusBusPulse {
            0% { transform: scale(.85); opacity: .85; }
            100% { transform: scale(1.4); opacity: 0; }
        }
    `;
    document.head.appendChild(style);
}

export function createCampusBusIcon(L) {
    installBusStyles();

    return L.divIcon({
        className: "campusos-bus-marker",
        html: `
            <div class="campusos-bus-shell">
                <span class="campusos-bus-shadow"></span>
                <span class="campusos-bus-icon">🚌</span>
                <span class="campusos-bus-pulse"></span>
            </div>
        `,
        iconSize: [56, 56],
        iconAnchor: [28, 28],
        popupAnchor: [0, -27]
    });
}

export function animateCampusBusMarker(marker, target, key, duration = 1800) {
    if (!marker || !Array.isArray(target)) return;

    const destination = [Number(target[0]), Number(target[1])];

    if (!destination.every(Number.isFinite)) return;

    const current = marker.getLatLng();
    const start = [current.lat, current.lng];

    const distance = Math.hypot(
        destination[0] - start[0],
        destination[1] - start[1]
    );

    if (distance < 0.000001) return;

    const radians = value => value * Math.PI / 180;
    const degrees = value => value * 180 / Math.PI;

    const lat1 = radians(start[0]);
    const lat2 = radians(destination[0]);
    const longitudeDifference = radians(destination[1] - start[1]);

    const y = Math.sin(longitudeDifference) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) * Math.cos(longitudeDifference);

    const bearing = (degrees(Math.atan2(y, x)) + 360) % 360;

    const busIcon = marker.getElement()?.querySelector(".campusos-bus-icon");

    if (busIcon) {
        busIcon.style.transform = `rotate(${bearing}deg)`;
    }

    const previous = activeAnimations.get(key);
    if (previous) cancelAnimationFrame(previous);

    const started = performance.now();

    function step(now) {
        const progress = Math.min((now - started) / duration, 1);
        const eased = progress * progress * (3 - 2 * progress);

        marker.setLatLng([
            start[0] + (destination[0] - start[0]) * eased,
            start[1] + (destination[1] - start[1]) * eased
        ]);

        if (progress < 1) {
            activeAnimations.set(key, requestAnimationFrame(step));
        } else {
            activeAnimations.delete(key);
        }
    }

    activeAnimations.set(key, requestAnimationFrame(step));
}

export function stopCampusBusAnimation(key) {
    const frame = activeAnimations.get(key);

    if (frame) cancelAnimationFrame(frame);

    activeAnimations.delete(key);
}
