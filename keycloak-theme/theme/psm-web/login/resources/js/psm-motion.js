(function () {
    const root = document.documentElement;

    // Keep the palette fixed when the parent theme applies a device preference.
    function keepNeutralPalette() {
        if (root.classList.contains("pf-v5-theme-dark")) {
            root.classList.remove("pf-v5-theme-dark");
        }
    }

    keepNeutralPalette();
    new MutationObserver(keepNeutralPalette).observe(root, {
        attributes: true,
        attributeFilter: ["class"],
    });

    document.addEventListener("DOMContentLoaded", function () {
        const panel = document.getElementById("kc-header");
        if (!panel) return;

        const scene = document.createElement("div");
        scene.className = "psm-scene";
        scene.setAttribute("aria-hidden", "true");

        for (const className of ["psm-orbit", "psm-scene-shadow", "psm-scene-fruit"]) {
            const layer = document.createElement("div");
            layer.className = className;
            scene.append(layer);
        }

        const control = document.createElement("button");
        control.type = "button";
        control.className = "psm-motion-control";

        const isIndonesian = /^id(?:-|$)/i.test(root.lang);
        const pauseLabel = isIndonesian ? "Jeda animasi" : "Pause animation";
        const playLabel = isIndonesian ? "Putar animasi" : "Play animation";
        let paused = false;

        function setPlayback() {
            const label = paused ? playLabel : pauseLabel;
            control.title = label;
            control.setAttribute("aria-label", label);
            panel.dataset.motionPaused = String(paused);
            scene.dataset.motionActive = String(!paused && !document.hidden);
        }

        control.addEventListener("click", function () {
            paused = !paused;
            setPlayback();
        });

        panel.append(scene, control);
        setPlayback();
        document.addEventListener("visibilitychange", setPlayback);
    });
})();
