// 2026-2027 School Spelling Bee Study List (Scripps National Spelling Bee)
// Typed from photos of the printed list. Words separated by spaces;
// alternate accepted spellings are joined with "|" (first one is the primary spelling).
// Use underscores for spaces inside a word (e.g. "a_cappella").

const RAW = {
  "1B": `
ran wind leg dirt
rod good most hurt
shy bunny down steps
drink silly sick path
mist stars truck fire
still hello bush late
pump shell yarn wings
sharp easy body house
rich shift heart tusk
shoot seal even dive
claws crack come fine
winter apple sound mossy
yellow shine chips beans
mouth spray year truth
paper rabbit feed tallest
inside frozen speak cliffs
whale market flock crunch
lizard beware sparkle sweater
nurse wrong hopped money
cabin darkness always sprout
carve shadows morning alive
earth friend lovely return
half swift grandfather footprints
fear thirsty peer gentle
riddle voice peach pancake
illness lead groan sloth
knit cloak parade whistle
total indoors trouble relax
finish holiday safety stout
spiders entire library guide
hospital mustard company ginger
narrow medium pennies hiking
foolish afraid remember result
charming source pearls tangy
beasts shivering barge grumpily
smoothly cottage humble seventy
dangle distance breeze soared
frazzled bamboo
`,
  "2B": `
buttons cuddle puffy tiptoed
clever basement burlap wetlands
invite butterflies kelp property
carefully sniffling beneath tractor
permit awning fickle relief
lunar boycotting molten elite
woven proclaim thimble custody
granola warrior rigid fierce
laughter salary disappear hurdler
lounge jovial inferior December
duration dictionary business reinstate
examine versus lullaby opposite
tissues marlin Halloween compliment
compromise incident Japanese investment
bifocals cutlery chisel fundraiser
geologist bellowed organism quail
atmosphere disappointment truant pamphlet
helium suggested chimpanzees desperate
annoyance interruption concentrate piñata
territory stragglers albino ridiculous
monorail exploratory indigo bratwurst
alphabetical integrity Oregon rebuttal
prejudice solidarity calico sputnik
cartridge segregation tortillas civilian
fertilizer|fertiliser apprentice synthetic Caesar
glamorous salamanders suspension
sorceress fictitious convertible snarkiness
singularity collateral initiation mascara
battalion precedent materialize|materialise magnesium
perimeter haddock optometrist
meticulous cosmodrome hypothermia schnauzer
megahertz regolith arthritis persnickety
insurrection pheasants pentathlete Senegal
fascism duende predecessor Polaroid
reservoir matrilineal conscious arnica
carrion glaucoma piteously adrenaline
elliptical staccato iridium romerillo
cemetery dachshund rendezvous Aeolus
`,
  "3B": `
newt thrummed censers lapels
generosity burnished embankment unrelenting
wallowing imperial mortar arsonists
mewling generator persistent authority
panoramic Doberman dominion decisively
gauntlets inanimate lemmings auditory
appetizing sentinels frequency self-sufficient
prospective subscription blithely conspicuous
preconception procession tenuous perpendicular
hemisphere seminal saxophone torrential
reluctance consulate canter sauntered
propeller modish cuisine juniper
settee unconscious influenza palazzo
finesse foliage odorant|odourant irrelevant
curriculum quizzically diplomatically
enigmatic increments crocheted calibrate
hypothesis reassurance apologetic credenza
comprehensible protectorate Delaware phenomenon
trenchant pulmonary undulating alleviate
despondent approximation phantasmal legation
echolocation glycerin|glycerine brazier|brasier diffidence
conflagration alabaster arachnid butane
thermotaxis arugula pathologically cataract
inaugurate vibrometer affinities quiche
bioluminescence mayonnaise embodiment euphemism
chickadee sputum porpoises acolyte
asymmetric cerulean psychological innocuous
sharpei cul-de-sac assemblage Tripoli
endothermy electrolytes leprosy neurological
éclair ototoxic eureka mysticetes
irascibility Aphrodite annelids Eritrea
a_cappella bogong_moth kerosene|kerosine forsythia
Amharic yakuza Pennsylvania salicylic_acid
Gloucester sensilla ampulla stomatopods
prosciutto eponymous solenodon frankincense
chitinous Presbyterian Sierra_Leone trichobothria
Krio lactobacillus Bildungsroman Cappadocia
Addis_Ababa spes_phthisica vibrissae
`
};

// Build WORDS = { "1B": [ {w: "ran", alts: ["ran"]}, ... ], ... }
const WORDS = {};
for (const level of Object.keys(RAW)) {
  WORDS[level] = RAW[level].trim().split(/\s+/).map(token => {
    const forms = token.split("|").map(f => f.replace(/_/g, " "));
    return { w: forms[0], alts: forms };
  });
}
