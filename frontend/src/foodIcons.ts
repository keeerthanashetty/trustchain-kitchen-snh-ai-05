export function getFoodEmoji(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("broccoli")) return "🥦";
  if (n.includes("spinach") || n.includes("lettuce") || n.includes("kale") || n.includes("greens")) return "🥬";
  if (n.includes("tomato")) return "🍅";
  if (n.includes("avocado")) return "🥑";
  if (n.includes("carrot")) return "🥕";
  if (n.includes("garlic")) return "🧄";
  if (n.includes("onion")) return "🧅";
  if (n.includes("pepper") || n.includes("capsicum")) return "🫑";
  if (n.includes("lemon") || n.includes("lime")) return "🍋";
  if (n.includes("banana")) return "🍌";
  if (n.includes("apple")) return "🍎";
  if (n.includes("berr") || n.includes("strawberr") || n.includes("blueberr")) return "🫐";
  if (n.includes("chicken")) return "🍗";
  if (n.includes("egg")) return "🥚";
  if (n.includes("milk")) return "🥛";
  if (n.includes("cheese") || n.includes("paneer")) return "🧀";
  if (n.includes("yogurt") || n.includes("cream")) return "🥣";
  if (n.includes("bread") || n.includes("toast") || n.includes("sourdough")) return "🍞";
  if (n.includes("rice") || n.includes("quinoa") || n.includes("oats")) return "🍚";
  if (n.includes("oil")) return "🫒";
  if (n.includes("tofu")) return "🧈";
  if (n.includes("potato")) return "🥔";
  if (n.includes("mushroom")) return "🍄";
  return "🥗";
}

export function normalizeItemName(name: string): string {
  const cleaned = name.trim().toLowerCase();
  const aliases: Record<string, string> = {
    egg: "eggs",
    "cherry tomatoes": "tomatoes",
    "cherry tomato": "tomatoes",
    tomato: "tomatoes",
    bananas: "banana",
    apples: "apple",
    onions: "onion",
    carrots: "carrot",
    "bell peppers": "bell pepper",
    yogurt: "greek yogurt",
    "plain greek yogurt": "greek yogurt",
    cheddar: "cheese",
    mozzarella: "cheese",
    sourdough: "bread",
    toast: "bread",
    strawberries: "berries",
    blueberries: "berries",
    "mixed berries": "berries",
  };
  return aliases[cleaned] ?? cleaned;
}

export function buildZeptoUrl(itemName: string): string {
  return `https://www.zeptonow.com/search?query=${encodeURIComponent(itemName.trim())}`;
}

export function buildBlinkitUrl(itemName: string): string {
  return `https://blinkit.com/s/?q=${encodeURIComponent(itemName.trim())}`;
}
