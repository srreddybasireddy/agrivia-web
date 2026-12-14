/**
 * Website API config. Paths match iOS/Android BackendConfig:
 *   prodApiURL = https://api.agrivia.ai/api
 *
 * On agrivia.ai the page calls same-origin /api/* (Cloudflare Worker + rate limit).
 * Local preview calls the origin API directly.
 */
(function (global) {
    const host = global.location && global.location.hostname;
    const useWorker = host === "agrivia.ai" || host === "www.agrivia.ai";

    global.AgriviaConfig = {
        apiBasePath: useWorker ? "/api" : "https://api.agrivia.ai/api",
        // Local and other non-production hosts can open Farm without Google.
        // agrivia.ai always requires a real session.
        farmPreview: !useWorker,
        category: "General",
        // Same names the farm API accepts. Advisor infers one from chat; do not show this as a picker.
        chatCategories: [
            "General",
            "Crops",
            "Cattle",
            "Garden",
            "Poultry & Eggs",
            "Birds & Bees",
            "Fish & Shrimp",
        ],
        genericAssetCategories: [
            "Garden",
            "Poultry & Eggs",
            "Birds & Bees",
            "Fish & Shrimp",
        ],
        deviceUuidStorageKey: "agrivia_web_device_uuid",
        deviceTokenStorageKey: "agrivia_web_device_token",
        chatTimeoutMs: 60000,
        welcomeTimeoutMs: 15000,
        rateTimeoutMs: 15000,
        maxQueryLength: 2000,
        followupDelayModelMs: 5000,
        followupDelaySkipMs: 3000,
        // Public OAuth Web client ID (not a secret). Backend must use the same value.
        googleClientId: "642954020467-89m9n76f5lpir54vb82qqbks5315v36f.apps.googleusercontent.com",
        sessionStorageKey: "agrivia_web_session",
        farmUuidStorageKey: "agrivia_web_farm_uuid",
    };
})(window);
