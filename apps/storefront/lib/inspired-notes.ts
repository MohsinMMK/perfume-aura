// Published notes of the original fragrance behind each Inspired scent, collected
// in December 2026 from the makers' own pages, or from an established retailer
// when the maker publishes none. The page, version and any disagreement between
// sources are in data/catalog/inspired-notes-evidence.json. Facts only: never add
// a note from memory, from another version, or from a fragrance database whose
// terms forbid business use. They describe the original, not our formula.

export type InspiredNotes = Readonly<{
  version: string;
  top: readonly string[];
  heart: readonly string[];
  base: readonly string[];
  /** Used alone when the sources give notes without an agreed top, heart and base. */
  key?: readonly string[];
}>;

export const inspiredNotesBySlug: Readonly<Record<string, InspiredNotes>> = {
  "inspired-by-bvlgari-tygar": {
    version: "Eau de Parfum",
    top: ["Grapefruit accord", "Ambergris accord"],
    heart: ["Ginger", "Ambrette seeds"],
    base: ["Ambrox", "Musk", "Patchouli", "Vetiver"],
  },
  "inspired-by-dior-sauvage": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Calabrian bergamot", "Ambroxan", "Elemi", "Woods"],
  },
  "inspired-by-louis-vuitton-afternoon-swim": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Bergamot", "Mandarin", "Orange", "Ginger", "Ambergris"],
  },
  "inspired-by-creed-green-irish-tweed": {
    version: "Eau de Parfum",
    top: ["Peppermint", "Verbena", "Lemon", "Bergamot", "Galbanum"],
    heart: ["Geranium", "Lavender", "Violet"],
    base: ["Sandalwood", "Cedarwood", "Ambroxan", "Oakmoss"],
  },
  "inspired-by-creed-aventus": {
    version: "Eau de Parfum",
    top: ["Lemon", "Pink pepper", "Apple", "Bergamot", "Blackcurrant"],
    heart: ["Pineapple", "Jasmine", "Patchouli"],
    base: ["Birch", "Ambroxan", "Cedarwood", "Oakmoss", "Musk"],
  },
  "inspired-by-rasasi-hawas-for-him": {
    version: "Eau de Parfum",
    top: ["Apple", "Bergamot", "Lemon", "Cinnamon"],
    heart: ["Orange blossom", "Cardamom", "Plum"],
    base: ["Patchouli", "Grey amber", "Driftwood", "Musk"],
  },
  "inspired-by-roja-parfums-elysium-pour-homme": {
    version: "Parfum Cologne",
    top: ["Lemon", "Bergamot", "Grapefruit", "Lime", "Lavender", "Thyme"],
    heart: ["Lily of the valley", "Rose de mai", "Jasmine de Grasse", "Apple", "Blackcurrant"],
    base: ["Galbanum", "Pink pepper", "Cypriol", "Vetiver", "Cedarwood", "Juniper berry"],
  },
  "inspired-by-emporio-armani-stronger-with-you": {
    version: "Eau de Toilette",
    top: ["Cardamom", "Pink pepper", "Violet leaves"],
    heart: ["Sage"],
    base: ["Vanilla", "Chestnut accord", "Musk"],
  },
  "inspired-by-gissah-hudson-valley": {
    version: "Eau de Parfum",
    top: ["Blackcurrant", "Saffron"],
    heart: ["Rose"],
    base: ["Patchouli", "Amber"],
  },
  "inspired-by-gucci-flora": {
    version: "Eau de Toilette",
    top: ["Citrus fruit", "Peony", "Mandarin"],
    heart: ["Rose", "Pink pepper", "Osmanthus"],
    base: ["Patchouli", "Sandalwood", "Vanilla"],
  },
  "inspired-by-yves-saint-laurent-y": {
    version: "Eau de Toilette",
    top: ["White aldehydes", "Bergamot", "Primofiore lemon", "Elemi", "Ginger"],
    heart: ["Geranium absolute", "Juniper berry", "Clary sage", "Lavender"],
    base: ["Incense", "Ambergris accord", "Cedarwood", "Balsam absolute", "Vanilla accord"],
  },
  "inspired-by-xerjoff-alexandria-ii": {
    version: "Parfum",
    top: ["Apple", "Cinnamon", "Lavender", "Rosewood"],
    heart: ["Cedarwood", "Lily of the valley", "Bulgarian rose"],
    base: ["Amber", "Laotian oud", "Musk", "Sandalwood", "Vanilla"],
  },
  "inspired-by-ajmal-aurum": {
    version: "Eau de Parfum",
    top: ["Raspberry", "Neroli", "Orange", "Lemon"],
    heart: ["Orange blossom", "Jasmine", "Saffron", "Gardenia", "Lychee"],
    base: ["Musk", "Amber", "Honey", "Sandalwood", "Patchouli", "Vanilla"],
  },
  "inspired-by-giorgio-armani-acqua-di-gio": {
    version: "Eau de Toilette",
    top: ["Marine notes", "Bergamot"],
    heart: ["Jasmine", "Cedarwood", "Rosemary"],
    base: ["White musk", "Patchouli"],
  },
  "inspired-by-azzaro-chrome": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Bergamot", "Transparent musk", "Mate leaves"],
  },
  "inspired-by-versace-pour-homme": {
    version: "Eau de Toilette",
    top: ["Bergamot", "Neroli", "Citron of Diamante", "Bitter orange leaves"],
    heart: ["Geranium", "Clary sage", "Blue hyacinth"],
    base: ["Oud wood", "Mineral amber", "Cedarwood"],
  },
  "inspired-by-ralph-lauren-polo-sport": {
    version: "Eau de Toilette",
    top: ["Tangerine", "Lavender", "Lemon", "Mint", "Aldehydes", "Bergamot"],
    heart: ["Marine accord", "Geranium", "Ginger", "Jasmine", "Nutmeg", "Orange blossom"],
    base: ["Sandalwood", "Vetiver", "Musk", "Oakmoss", "Amber"],
  },
  "inspired-by-chanel-bleu-de-chanel": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Citrus", "Cedar", "New Caledonian sandalwood"],
  },
  "inspired-by-prada-luna-rossa": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Bitter orange", "Lavender", "Clary sage", "Spearmint", "Ambroxan", "Ambrette"],
  },
  "inspired-by-calvin-klein-ck-one": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Bergamot", "Papaya", "Cardamom", "Violet", "Rose", "Musk"],
  },
  "inspired-by-al-rehab-blue": {
    version: "perfume oil",
    top: ["Mandarin orange", "Blackcurrant", "Galbanum", "Violet", "Neroli"],
    heart: ["Iris", "Raspberry", "Jasmine", "Lily of the valley", "Hyacinth", "Narcissus"],
    base: ["Amber", "Oakmoss", "Sandalwood", "Vetiver", "Cedar", "Ylang-ylang"],
  },
  "inspired-by-rasasi-hawas-ice": {
    version: "Eau de Parfum",
    top: ["Apple", "Bergamot", "Lemon", "Star anise"],
    heart: ["Orange blossom", "Marine accord", "Plum", "Cardamom"],
    base: ["Moss", "Driftwood", "Amber", "Musk"],
  },
  "inspired-by-bvlgari-aqva-pour-homme": {
    version: "Eau de Toilette",
    top: ["Mandarin", "Petitgrain"],
    heart: ["Santolina", "Posidonia"],
    base: ["Mineral amber", "Clary sage"],
  },
  "inspired-by-ralph-lauren-polo-blue": {
    version: "Eau de Toilette",
    top: ["Cantaloupe melon", "Cucumber", "Watery melon", "Bergamot"],
    heart: ["Aquatic accord", "Clary sage", "Geranium", "Basil verbena"],
    base: ["Washed suede", "Patchouli", "Musk"],
  },
  "inspired-by-davidoff-cool-water-woman": {
    version: "Eau de Toilette",
    top: ["Watermelon", "Pineapple"],
    heart: ["Lily of the valley"],
    base: ["Blackcurrant", "Woods"],
  },
  "inspired-by-davidoff-cool-water": {
    version: "Eau de Toilette",
    top: ["Peppermint", "Lavender"],
    heart: ["Oakmoss", "Geranium", "Sandalwood"],
    base: ["Amber", "Musk"],
  },
  "inspired-by-versace-bright-crystal": {
    version: "Eau de Toilette",
    top: ["Yuzu", "Iced accord", "Pomegranate"],
    heart: ["Peony", "Magnolia", "Lotus flower"],
    base: ["Acajou", "Vegetal amber", "Musk"],
  },
  "inspired-by-cristiano-ronaldo-cr7": {
    version: "Eau de Toilette",
    top: ["Lavender", "Cardamom", "Artemisia", "Bergamot"],
    heart: ["Tobacco", "Cinnamon", "Cedar", "Iris"],
    base: ["Vanilla", "Musk", "Sandalwood", "Amber"],
  },
  "inspired-by-dunhill-icon": {
    version: "Eau de Parfum",
    top: ["Neroli", "Bergamot", "Black pepper", "Petitgrain"],
    heart: ["Lavender", "Cardamom", "Sage", "Juniper"],
    base: ["Orris leather accord", "Vetiver", "Oud wood", "Oakmoss"],
  },
  "inspired-by-diptyque-tam-dao": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Sandalwood", "Cedar", "Cypress", "Myrtle"],
  },
  "inspired-by-rabanne-1-million-lucky": {
    version: "Eau de Toilette",
    top: ["Plum", "Grapefruit", "Bergamot"],
    heart: ["Hazelnut", "Honey"],
    base: ["White cedarwood", "Patchouli", "Amber wood"],
  },
  "inspired-by-carolina-herrera-212-men": {
    version: "Eau de Toilette",
    top: ["Citrus leaves", "Cut grass"],
    heart: ["Gardenia", "Lavender"],
    base: ["Sandalwood", "Musk"],
  },
  "inspired-by-carolina-herrera-212-vip-men": {
    version: "Eau de Toilette",
    top: ["Caviar lime", "Frozen mint"],
    heart: ["Ginger", "Chilled vodka"],
    base: ["Kingwood", "Tonka bean"],
  },
  "inspired-by-azzaro-the-most-wanted": {
    version: "Eau de Parfum Intense",
    top: ["Cardamom"],
    heart: ["Toffee accord"],
    base: ["Amber woods"],
  },
  "inspired-by-tom-ford-oud-wood": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Cardamom", "Pink pepper", "Patchouli", "Amber", "Oud", "Tonka bean"],
  },
  "inspired-by-jimmy-choo-i-want-choo": {
    version: "Eau de Parfum",
    top: ["Mandarin juice", "Velvet peach"],
    heart: ["Red spider lily", "Jasmine sambac"],
    base: ["Vanilla", "Benzoin"],
  },
  "inspired-by-burberry-her": {
    version: "Eau de Parfum",
    top: ["Blackcurrant", "Blueberry", "Raspberry"],
    heart: ["Jasmine", "Violet"],
    base: ["Musk", "Dry amber"],
  },
  "inspired-by-rabanne-1-million": {
    version: "Eau de Toilette",
    top: ["Blood mandarin", "Peppermint"],
    heart: ["Rose", "Cinnamon"],
    base: ["Leather", "Amberketal"],
  },
  "inspired-by-giorgio-armani-si-passione": {
    version: "Eau de Parfum",
    top: ["Blackcurrant", "Pear"],
    heart: ["Rose", "Jasmine"],
    base: ["Cedarwood"],
  },
  "inspired-by-ralph-lauren-polo-sport-woman": {
    version: "Eau de Toilette",
    top: ["Melon", "Lemon", "Spearmint", "Eucalyptus", "Orange blossom", "Aldehydes"],
    heart: ["Cyclamen", "Lily", "Ylang-ylang", "Poppy", "Violet", "Rose"],
    base: ["Cedar", "Oak", "Sandalwood", "Amber", "Patchouli", "Ebony wood"],
  },
  "inspired-by-jean-paul-gaultier-ultra-male": {
    version: "Eau de Toilette Intense",
    top: [], heart: [], base: [],
    key: ["Black lavender", "Pear", "Woody vanilla"],
  },
  "inspired-by-gucci-bloom": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Tuberose", "Jasmine bud", "Rangoon creeper"],
  },
  "inspired-by-viktor-rolf-flowerbomb": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Peony", "Centifolia rose", "Freesia", "Vanilla"],
  },
  "inspired-by-chanel-coco": {
    version: "Eau de Parfum",
    top: ["Mandarin"],
    heart: ["Jasmine", "Ylang-ylang", "Orange blossom"],
    base: ["Patchouli", "Tonka bean", "Benzoin"],
  },
  "inspired-by-rabanne-invictus": {
    version: "Eau de Toilette",
    top: ["Grapefruit"],
    heart: ["Marine accord"],
    base: ["Guaiac wood", "Patchouli", "Ambergris"],
  },
  "inspired-by-yves-saint-laurent-libre": {
    version: "Eau de Parfum",
    top: ["Mandarin", "Petitgrain", "Lavandin", "Blackcurrant"],
    heart: ["Lavender", "Jasmine sambac", "Jasmine grandiflorum", "Orange flower"],
    base: ["Vanilla", "Cedarwood", "Ambergris accord", "Musk"],
  },
  "inspired-by-xerjoff-erba-pura": {
    version: "Eau de Parfum",
    top: ["Lemon", "Calabrian bergamot", "Sicilian orange"],
    heart: ["Mediterranean fruits"],
    base: ["Amber", "Madagascar vanilla", "White musk"],
  },
  "inspired-by-maison-francis-kurkdjian-baccarat-rouge-540": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Jasmine", "Saffron", "Cedarwood", "Ambergris accord"],
  },
  "inspired-by-louis-vuitton-ombre-nomade": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Oud wood", "Benzoin", "Incense", "Raspberry"],
  },
  "inspired-by-prada-candy": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Benzoin", "Caramel accord", "White musk"],
  },
  "inspired-by-tom-ford-black-orchid": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Black truffle", "Ylang-ylang", "Black orchid", "Black plum", "Rum absolute", "Patchouli"],
  },
  "inspired-by-dior-homme-intense": {
    version: "Eau de Parfum Intense",
    top: ["Iris"],
    heart: ["Ambrette"],
    base: ["Virginia cedar"],
  },
  "inspired-by-parfums-de-marly-delina": {
    version: "Eau de Parfum",
    top: ["Bergamot", "Lychee", "Rhubarb"],
    heart: ["Damascena rose", "Nutmeg"],
    base: ["Cashmeran", "Musk", "Vetiver"],
  },
  "inspired-by-al-rehab-choco-musk": {
    version: "perfume oil",
    top: [], heart: [], base: [],
    key: ["Chocolate", "Musk", "Vanilla", "Cinnamon", "Rose", "Amber"],
  },
  "inspired-by-rabanne-1-million-elixir": {
    version: "Parfum Intense",
    top: ["Damascena rose"],
    heart: ["Vanilla absolute"],
    base: ["Cedarwood"],
  },
  "inspired-by-narciso-rodriguez-for-her": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Osmanthus", "Musk", "Amber woods"],
  },
  "inspired-by-carolina-herrera-good-girl": {
    version: "Eau de Parfum",
    top: ["Almond"],
    heart: ["Jasmine sambac", "Tuberose"],
    base: ["Tonka bean", "Cocoa"],
  },
  "inspired-by-yves-saint-laurent-black-opium": {
    version: "Eau de Parfum",
    top: ["Green tangerine", "Pear"],
    heart: ["Jasmine tea petal", "Orange flower petal"],
    base: ["Green coffee", "White woods accord"],
  },
  "inspired-by-hermes-terre-dhermes": {
    version: "Eau de Toilette",
    top: [], heart: [], base: [],
    key: ["Grapefruit", "Cedar", "Flint"],
  },
  "inspired-by-tom-ford-tobacco-vanille": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Tobacco leaf", "Ginger", "Spices", "Tonka bean", "Cocoa", "Fruit accord"],
  },
  "inspired-by-victorias-secret-bombshell": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Purple passion fruit", "Shangri-la peony", "Vanilla orchid"],
  },
  "inspired-by-bvlgari-man-in-black": {
    version: "Eau de Parfum",
    top: ["Spicy accord", "Ambery rum"],
    heart: ["Tuberose absolute", "Leather accord"],
    base: ["Benzoin", "Guaiac wood"],
  },
  "inspired-by-versace-dylan-blue-pour-homme": {
    version: "Eau de Toilette",
    top: ["Water notes", "Fig leaves", "Bergamot", "Grapefruit"],
    heart: ["Violet leaves", "Patchouli", "Papyrus", "Black pepper", "Ambroxan"],
    base: ["Musk", "Tonka bean", "Saffron", "Frankincense"],
  },
  "inspired-by-tom-ford-ombre-leather": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Black leather accord", "Cardamom", "Jasmine sambac", "Patchouli", "White moss", "Amber"],
  },
  "inspired-by-dior-purple-oud": {
    version: "Eau de Parfum",
    top: [], heart: [], base: [],
    key: ["Oud wood", "Saffron", "Pink pepper", "Sweet orange"],
  },
  "inspired-by-lattafa-yara-candy": {
    version: "Eau de Parfum",
    top: ["Green mandarin", "Blackcurrant"],
    heart: ["Strawberry fizz candy", "Gardenia"],
    base: ["Sandalwood", "Vanilla syrup", "Musk", "Amber"],
  },
  "inspired-by-lattafa-khamrah": {
    version: "Eau de Parfum",
    top: ["Bergamot", "Cinnamon", "Nutmeg"],
    heart: ["Dates accord", "Lily of the valley", "Praline", "Tuberose"],
    base: ["Roasted tonka", "Laos benzoin", "Myrrh", "Akigalawood", "Vanilla", "Amber wood"],
  },
  "inspired-by-ajmal-wisal": {
    version: "Eau de Parfum",
    top: ["Lemon", "Geranium", "Rose"],
    heart: ["Rose", "Jasmine", "Clove"],
    base: ["Styrax", "Amber", "Musk"],
  },
  "inspired-by-lattafa-khamrah-qahwa": {
    version: "Eau de Parfum",
    top: ["Ginger", "Cinnamon", "Cardamom"],
    heart: ["Praline", "Candied fruits", "White flowers"],
    base: ["Arabica coffee", "Tonka bean", "Musk", "Benzoin", "Vanilla"],
  },
  "inspired-by-rasasi-daarej-pour-homme": {
    version: "Eau de Parfum",
    top: ["Cardamom", "Mugwort", "Cumin"],
    heart: ["Rose", "Orris"],
    base: ["Sandalwood", "Patchouli", "Amber", "Musk", "Vanilla", "Tonka"],
  },
  "inspired-by-al-rehab-sabaya": {
    version: "perfume spray",
    top: ["Grapefruit", "Blackcurrant", "Lemon", "Bergamot"],
    heart: ["Plum", "Rose", "Peony", "Orange blossom"],
    base: ["Amber", "Sandalwood", "Patchouli", "Musk", "Vanilla"],
  },
  "inspired-by-gissah-imperial-valley": {
    version: "Eau de Parfum",
    top: ["Davana", "Italian bergamot", "Pink pepper"],
    heart: ["White amber", "African rosemary", "Oud"],
    base: ["Musk", "Leather", "Haitian vetiver"],
  },
};

// Black Afgano's maker publishes no notes and shops disagree. No "CR7 Sport" could
// be confirmed. The others exist in a men's and a women's version, so the owner
// must say which one we follow; both are in the evidence file.
export const pendingInspiredNoteSlugs: readonly string[] = [
  "inspired-by-nasomatto-black-afgano",
  "inspired-by-jean-paul-gaultier-scandal",
  "inspired-by-armaf-club-de-nuit",
  "inspired-by-burberry-weekend",
  "inspired-by-calvin-klein-escape",
  "inspired-by-gucci-guilty",
  "inspired-by-cristiano-ronaldo-cr7-sport",
];
