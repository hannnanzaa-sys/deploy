-- PATCH: HANX HUB Auto-Activate v2
-- Menyesuaikan response parser dengan format backend /api/auto-activate.js

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local LocalPlayer = Players.LocalPlayer

-- Konfigurasi Endpoint
local AUTO_ACTIVATE_URL = "https://hanxhub.vercel.app/api/auto-activate"
local CACHE_FILE = "HanxHub/auto_activate_cache_v2.json"
local CACHE_TTL = 300 -- 5 menit

-- Helper: Fungsi request kompatibel berbagai executor
local function getRequestFunc()
    if type(request) == "function" then return request end
    if type(http_request) == "function" then return http_request end
    if type(syn) == "table" and type(syn.request) == "function" then return syn.request end
    if type(http) == "table" and type(http.request) == "function" then return http.request end
    return nil
end

-- Helper: UUID untuk header tracking
local function uuid()
    local template = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    return string.gsub(template, '[xy]', function(c)
        local v = (c == 'x') and math.random(0, 0xf) or math.random(8, 0xb)
        return string.format('%x', v)
    end)
end

-- Baca cache
local function readCache()
    if type(readfile) == "function" and type(isfile) == "function" then
        local ok, raw = pcall(function()
            if isfile(CACHE_FILE) then return readfile(CACHE_FILE) end
        end)
        if ok and raw then
            local okDecode, data = pcall(function() return HttpService:JSONDecode(raw) end)
            if okDecode and data and data.cachedAt and (os.time() - data.cachedAt < CACHE_TTL) then
                return data
            end
        end
    end
    return nil
end

-- Tulis cache
local function writeCache(data)
    if type(writefile) == "function" then
        pcall(function()
            data.cachedAt = os.time()
            writefile(CACHE_FILE, HttpService:JSONEncode(data))
        end)
    end
end

-- Fungsi Utama: Auto-Activate
local function runAutoActivate()
    local cached = readCache()
    if cached then
        return cached
    end

    local reqFn = getRequestFunc()
    if not reqFn then
        warn("[HANX] Executor tidak mendukung HTTP request.")
        return { activated = false, message = "HTTP unsupported" }
    end

    local payload = {
        userId = LocalPlayer.UserId
    }

    local ok, res = pcall(reqFn, {
        Url = AUTO_ACTIVATE_URL,
        Method = "POST",
        Headers = {
            ["Content-Type"] = "application/json",
            ["X-Hanx-Hub"] = "v5.6",
            ["X-Hanx-UserId"] = tostring(LocalPlayer.UserId),
            ["X-Nonce"] = uuid()
        },
        Body = HttpService:JSONEncode(payload)
    })

    if not ok or not res or not res.Body then
        warn("[HANX] Gagal terhubung ke server auto-activate.")
        return { activated = false, message = "Network Error" }
    end

    local okDecode, data = pcall(function() return HttpService:JSONDecode(res.Body) end)
    if not okDecode or type(data) ~= "table" then
        warn("[HANX] Response auto-activate tidak valid.")
        return { activated = false, message = "Invalid Response" }
    end

    -- Simpan ke cache hanya jika activated = true atau false dengan message
    writeCache(data)
    return data
end

-- Fungsi untuk menerapkan status ke Engine GUI HANX
local function applyLicenseToHanx(data)
    if not data then return end

    -- Cek field `activated` (sesuai backend Vercel)
    if data.activated == true and data.success == true then
        Hanx.Role = "VIP"
        Hanx.IsVip = true
        Hanx.VipExpiresAt = tonumber(data.expiresAt) or (os.time() + 86400)
        Hanx.VipDurationSeconds = tonumber(data.durationSeconds) or (Hanx.VipExpiresAt - os.time())
        Hanx.VipDays = tonumber(data.days) or (Hanx.VipDurationSeconds / 86400)
        Hanx.VipKey = tostring(data.key or "AUTO_ACTIVATED")
        Hanx.VipActivatedAt = os.time()

        if type(Hanx.SaveSession) == "function" then
            Hanx:SaveSession()
        end

        print("[HANX] VIP AKTIF. Expired pada:", os.date("%Y-%m-%d %H:%M:%S", Hanx.VipExpiresAt))
    else
        -- Kondisi FREE / Expired / Belum Beli
        Hanx.Role = "FREE"
        Hanx.IsVip = false
        Hanx.VipKey = ""
        Hanx.VipExpiresAt = nil
        Hanx.VipActivatedAt = nil
        Hanx.VipDays = 0
        Hanx.VipDurationSeconds = 0

        print("[HANX] FREE USER. Alasan:", data.message or "Belum VIP")
    end

    -- Update environment global
    pcall(function()
        local env = getSafeGenv()
        if env then env.HanxRole = Hanx.Role end
        _G.HanxRole = Hanx.Role
    end)
end

-- EKSEKUSI SAAT SCRIPT DIMUAT
task.spawn(function()
    local licenseData = runAutoActivate()
    applyLicenseToHanx(licenseData)
    
    -- Notifikasi GUI
    if type(Hanx.Notify) == "function" then
        if Hanx.IsVip then
            Hanx:Notify("VIP AKTIF", "Lisensi terhubung ke akun Roblox: " .. tostring(licenseData.key or "Auto"), 5)
        elseif licenseData.message then
            Hanx:Notify("STATUS FREE", tostring(licenseData.message), 5)
        end
    end
end)
