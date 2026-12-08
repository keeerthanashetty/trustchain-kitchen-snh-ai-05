export function KraftGroceryBagArt({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 260 280"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Leafy greens */}
      <ellipse cx="96" cy="76" rx="34" ry="44" transform="rotate(-18 96 76)" fill="#22C55E" />
      <ellipse cx="122" cy="64" rx="28" ry="42" transform="rotate(8 122 64)" fill="#16A34A" />
      <ellipse cx="78" cy="92" rx="26" ry="34" transform="rotate(-32 78 92)" fill="#4ADE80" />

      {/* Broccoli */}
      <circle cx="152" cy="96" r="22" fill="#15803D" />
      <circle cx="170" cy="108" r="18" fill="#166534" />
      <circle cx="144" cy="114" r="17" fill="#22C55E" />

      {/* Red Bell Pepper */}
      <rect x="82" y="96" width="44" height="48" rx="18" transform="rotate(-12 82 96)" fill="#EF4444" />
      <rect x="94" y="102" width="14" height="32" rx="7" transform="rotate(-12 94 102)" fill="#F87171" opacity="0.55" />
      <path d="M100 94 C101 86, 107 84, 109 92" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />

      {/* Yellow Bell Pepper */}
      <rect x="118" y="82" width="36" height="40" rx="14" transform="rotate(14 118 82)" fill="#FBBF24" />
      <path d="M138 80 C140 73, 146 73, 146 80" stroke="#15803D" strokeWidth="3.5" strokeLinecap="round" />

      {/* Carrot */}
      <path d="M148 134 L208 158 C214 160, 212 169, 205 168 L142 152 Z" fill="#FB923C" />
      <path d="M158 143 L163 149 M175 148 L179 154 M191 154 L194 159" stroke="#EA580C" strokeWidth="2.5" strokeLinecap="round" />

      {/* Corn */}
      <ellipse cx="148" cy="134" rx="34" ry="13" transform="rotate(-24 148 134)" fill="#FDE047" />
      <path d="M126 144 C140 132, 160 124, 178 122" stroke="#F59E0B" strokeWidth="2" strokeDasharray="3 4" />

      {/* Kraft Paper Bag Body */}
      <g transform="rotate(-22 86 200)">
        <path
          d="M22 128 L168 128 L156 266 C155 272, 150 276, 144 276 L46 276 C40 276, 35 272, 34 266 Z"
          fill="#E6C29F"
        />
        {/* Side fold */}
        <path d="M142 128 L168 128 L156 266 L136 276 Z" fill="#D4A373" />
        {/* Top cuff fold */}
        <path d="M22 128 L168 128 L164 144 L26 144 Z" fill="#C99665" opacity="0.5" />
        {/* Cute leaf emblem on bag */}
        <circle cx="92" cy="204" r="20" fill="#D4A373" opacity="0.45" />
        <path
          d="M84 210 C84 196, 98 192, 102 194 C102 206, 94 214, 84 210 Z"
          fill="#0A6847"
        />
      </g>
    </svg>
  );
}

export function FreshMealPlateArt({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 250"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* White rectangular ceramic platter */}
      <g transform="rotate(14 145 125)">
        <rect x="64" y="24" width="165" height="200" rx="22" fill="#FFFFFF" />
        <rect x="76" y="36" width="141" height="176" rx="14" fill="#F8FAFC" stroke="#E2E8F0" strokeWidth="2" />

        {/* Cute avocado & veggie rolls */}
        <circle cx="116" cy="78" r="21" fill="#1E293B" />
        <circle cx="116" cy="78" r="16" fill="#FFFFFF" />
        <circle cx="113" cy="76" r="7" fill="#4ADE80" />
        <circle cx="121" cy="82" r="5" fill="#FB7185" />

        <circle cx="168" cy="86" r="21" fill="#1E293B" />
        <circle cx="168" cy="86" r="16" fill="#FFFFFF" />
        <circle cx="165" cy="84" r="7" fill="#4ADE80" />
        <circle cx="173" cy="90" r="5" fill="#FBBF24" />

        <circle cx="114" cy="134" r="21" fill="#1E293B" />
        <circle cx="114" cy="134" r="16" fill="#FFFFFF" />
        <circle cx="112" cy="132" r="7" fill="#FB923C" />
        <circle cx="119" cy="138" r="5" fill="#4ADE80" />

        <circle cx="166" cy="142" r="21" fill="#1E293B" />
        <circle cx="166" cy="142" r="16" fill="#FFFFFF" />
        <circle cx="163" cy="140" r="7" fill="#4ADE80" />
        <circle cx="171" cy="146" r="5" fill="#FB7185" />

        {/* Fresh herb garnish */}
        <ellipse cx="140" cy="184" rx="14" ry="8" transform="rotate(-20 140 184)" fill="#22C55E" />
        <ellipse cx="154" cy="186" rx="12" ry="7" transform="rotate(18 154 186)" fill="#16A34A" />
      </g>

      {/* Wooden chopsticks */}
      <rect x="26" y="70" width="8" height="170" rx="4" transform="rotate(-16 26 70)" fill="#D97706" />
      <rect x="42" y="66" width="8" height="170" rx="4" transform="rotate(-14 42 66)" fill="#F59E0B" />
      <rect x="22" y="102" width="32" height="12" rx="4" transform="rotate(-15 22 102)" fill="#FDE68A" />
    </svg>
  );
}

export function CardFridgeArt({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="18" y="8" width="60" height="80" rx="14" fill="#FFE4E6" stroke="#7A162E" strokeWidth="3" />
      <line x1="18" y1="36" x2="78" y2="36" stroke="#7A162E" strokeWidth="3" />
      <rect x="64" y="18" width="4" height="11" rx="2" fill="#7A162E" />
      <rect x="64" y="45" width="4" height="18" rx="2" fill="#7A162E" />
      {/* Cute produce inside peek */}
      <circle cx="36" cy="58" r="7" fill="#22C55E" />
      <circle cx="48" cy="60" r="6" fill="#EF4444" />
      <rect x="30" y="70" width="24" height="8" rx="4" fill="#FBBF24" />
    </svg>
  );
}

export function CardGroceryBasketArt({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 110 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Baguette */}
      <ellipse cx="72" cy="36" rx="13" ry="26" transform="rotate(24 72 36)" fill="#F59E0B" />
      <path d="M68 24 L76 28 M64 34 L72 38" stroke="#FEF3C7" strokeWidth="2.5" strokeLinecap="round" />

      {/* Milk bottle */}
      <rect x="44" y="18" width="20" height="36" rx="6" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="2" />
      <rect x="48" y="12" width="12" height="7" rx="2" fill="#0A6847" />

      {/* Fresh spinach */}
      <ellipse cx="32" cy="36" rx="13" ry="18" transform="rotate(-18 32 36)" fill="#22C55E" />
      <ellipse cx="42" cy="40" rx="10" ry="15" transform="rotate(10 42 40)" fill="#16A34A" />

      {/* Tomato */}
      <circle cx="62" cy="48" r="10" fill="#EF4444" />

      {/* Woven Basket */}
      <path
        d="M16 48 L94 48 L84 84 C83 88, 79 90, 75 90 L35 90 C31 90, 27 88, 26 84 Z"
        fill="#E9C46A"
        stroke="#B45309"
        strokeWidth="2.5"
      />
      <rect x="13" y="44" width="84" height="9" rx="4.5" fill="#D4A373" stroke="#B45309" strokeWidth="2" />
      <line x1="36" y1="53" x2="39" y2="88" stroke="#B45309" strokeWidth="2" opacity="0.45" />
      <line x1="55" y1="53" x2="55" y2="88" stroke="#B45309" strokeWidth="2" opacity="0.45" />
      <line x1="74" y1="53" x2="71" y2="88" stroke="#B45309" strokeWidth="2" opacity="0.45" />
    </svg>
  );
}
