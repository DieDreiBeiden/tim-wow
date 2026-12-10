-- Tim Händler: schreibt beim Öffnen eines Händlers dessen Angebot in TimHaendlerDB (SavedVariables).
-- Gespeichert wird pro NPC: Name, Zone, Fraktion des Spielers, Ruf beim NPC, Zeitpunkt und je Item
-- { Preis in Kupfer, Stückzahl pro Kauf, Vorrat (-1 = unbegrenzt), 1 wenn zusätzlich Marken/Ehre nötig }.
-- Keine Charakter- oder Accountdaten.

local frame = CreateFrame("Frame")
local pending = false

local function npcId()
  local guid = UnitGUID("npc")
  if not guid then return nil end
  local kind, _, _, _, _, id = strsplit("-", guid)
  if kind ~= "Creature" then return nil end
  return tonumber(id)
end

local function itemInfo(i)
  if C_MerchantFrame and C_MerchantFrame.GetItemInfo then
    local info = C_MerchantFrame.GetItemInfo(i)
    if info then return info.price, info.stackCount, info.numAvailable, info.hasExtendedCost end
  end
  local _, _, price, qty, avail, _, _, ext = GetMerchantItemInfo(i)
  return price, qty, avail, ext
end

local function scan(quiet)
  pending = false
  local id = npcId()
  if not id then return end
  TimHaendlerDB = TimHaendlerDB or { v = 1, npcs = {} }
  TimHaendlerDB.npcs = TimHaendlerDB.npcs or {}
  local items, n, missing = {}, 0, 0
  for i = 1, GetMerchantNumItems() do
    local link = GetMerchantItemLink(i)
    local itemId = link and tonumber(link:match("item:(%d+)"))
    if itemId then
      local price, qty, avail, ext = itemInfo(i)
      items[itemId] = { price or 0, qty or 1, avail or -1, ext and 1 or 0 }
      n = n + 1
    else
      missing = missing + 1
    end
  end
  if n == 0 then return end
  TimHaendlerDB.npcs[id] = {
    n = UnitName("npc"), z = GetRealZoneText(), f = UnitFactionGroup("player"),
    r = UnitReaction("npc", "player"), t = time(), i = items,
  }
  if missing > 0 then
    -- Manche Items sind noch nicht im Cache: gleich noch einmal lesen.
    if C_Timer and not pending then pending = true; C_Timer.After(1, function() scan(false) end) end
  elseif not quiet then
    print(("|cffffd100Tim|r: %d Angebote von %s gespeichert."):format(n, UnitName("npc") or "?"))
  end
end

frame:RegisterEvent("MERCHANT_SHOW")
frame:RegisterEvent("MERCHANT_UPDATE")
frame:SetScript("OnEvent", function(_, event)
  scan(event == "MERCHANT_UPDATE")
end)

SLASH_TIMHAENDLER1 = "/tim"
SlashCmdList.TIMHAENDLER = function()
  local npcs, items, seen = 0, 0, {}
  for _, v in pairs((TimHaendlerDB or {}).npcs or {}) do
    npcs = npcs + 1
    for itemId in pairs(v.i or {}) do if not seen[itemId] then seen[itemId] = true; items = items + 1 end end
  end
  print(("|cffffd100Tim|r: %d Händler, %d verschiedene Items gespeichert. Datei: WTF/Account/<Name>/SavedVariables/TimHaendler.lua"):format(npcs, items))
end
