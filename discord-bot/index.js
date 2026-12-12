/**
 * TrueBeast — Beast Bot (AI Support)
 * ====================================
 * Monitors a dedicated support channel and answers questions using
 * Claude Haiku + a Firestore knowledge base + live Discord/Steam context.
 *
 * Env vars:
 *   DISCORD_BOT_TOKEN    — bot token from Discord Developer Portal
 *   SUPPORT_CHANNEL_ID   — channel ID(s) to monitor, comma-separated
 *   MOD_CHANNEL_ID       — channel ID for mod notifications
 *   MOD_ROLE_ID          — role ID to ping for mod notifications
 *   ANTHROPIC_API_KEY    — Claude API key
 *   FIREBASE_PROJECT_ID  — e.g. "truebeast-support"
 *   FIREBASE_API_KEY     — public web API key from Firebase
 *   STEAM_API_KEY        — Steam Web API key (store.steampowered.com/dev/apikey)
 *   STEAM_ID             — Steam 64-bit ID
 */

require('dotenv').config();
require('./firebase-auth'); // signs Firestore requests in as the bot account (see firestore.rules)

const {
    Client, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits,
    ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle,
    SlashCommandBuilder, REST, Routes, AttachmentBuilder,
    AuditLogEvent, MessageFlags,
    StringSelectMenuBuilder, StringSelectMenuOptionBuilder, UserSelectMenuBuilder,
    UserFlags, GuildMemberFlags,
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
    MediaGalleryBuilder, MediaGalleryItemBuilder,
    ContextMenuCommandBuilder, ApplicationCommandType,
} = require('discord.js');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
try { GlobalFonts.loadFontsFromDir('/usr/share/fonts'); } catch (_) {}
const tf = require('@tensorflow/tfjs');
const nsfwjs = require('nsfwjs');

const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, StreamType, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const path = require('path');
const sodium = require('libsodium-wrappers');
const { pondCommands, isPondCommand, handlePondInteraction, isPondButton, handlePondButtonInteraction, isPondModal, handlePondModalInteraction, startPondTicker } = require('./pond');
const { startCasino, isCasinoInteraction, handleCasinoInteraction, flushCasino } = require('./casino');
const { startSessions, isSessionInteraction, handleSessionInteraction, handleSessionChannelDelete, flushSessions } = require('./sessions');
const { vcPingCommands, isVcPingCommand, handleVcPingCommand, startVcPing, flushVcPing } = require('./vcping');
const { recorderCommands, isRecorderCommand, handleRecorderCommand, isRecorderInteraction, handleRecorderInteraction, startRecorder, flushRecorder, postRecordingStation } = require('./recorder');
const { setDropsClient, isDropInteraction, handleDropInteraction } = require('./drops-discord');
const { streakCommands, isStreakCommand, isStreakButton, handleStreakCommand, handleStreakAutocomplete, handleStreakButton, streakTick, initStreaks, serializeStreaks, saveStreakMirror } = require('./streaks');
// Words that must never be used by the Unscramble game (checked at pick time, so they stay
// banned even if someone re-adds them to a list below).
const UNSCRAMBLE_BANNED_WORDS = new Set(['partnership']);

// Curated common English words for the Unscramble game (4–6 letters, universally known).
// Every word has exactly one valid unscrambling among common English words — anagram pairs
// like lemon/melon are deliberately excluded so a correct-looking guess is never marked wrong.
const UNSCRAMBLE_WORDS = [
    // 4-letter words
    'beam','beef','bike','boot','buck','bulb','bulk','bump','burp','cake',
    'cite','clip','clog','club','colt','comb','crow','cube','cuff','curb',
    'dart','dash','deck','dirt','doll','drip','duck','duel','envy','epic',
    'fizz','flap','flop','foil','font','fuse','gale','gift','glue','goat',
    'gong','grid','grip','grub','gull','hawk','hazy','heap','hoof','hump',
    'husk','hymn','iris','jade','jail','jamb','jive','jolt','judo','jury',
    'kelp','kite','kiwi','knob','knot','lawn','lily','logo','loom','lush',
    'lynx','mask','mice','mild','mold','monk','moss','moth','muck','mule',
    'mush','navy','nook','oboe','opal','oval','pail','park','pave','peck',
    'pike','plus','pony','pork','prop','prow','puck','puff','pulp','puma',
    'punk','quiz','rash','sash','skip','smog','sofa','spud','suds','swan',
    'taxi','tofu','tomb','trek','tuba','ugly','vent','volt','whip','wink',
    'worm','yard','yarn','yeti','yolk','zinc',
    // 5-letter words
    'acorn','adobe','aisle','algae','alpha','altar','amber','amigo','annex','apron',
    'argue','armor','aroma','arrow','aspen','audio','awake','bacon','badge','balmy',
    'banjo','baron','basil','basin','batch','baton','bayou','beefy','beige','bench',
    'berry','bicep','biome','birch','bison','bland','blaze','bless','blimp','blink',
    'bliss','blond','blues','bluff','blunt','blurb','blush','booth','botch','brand',
    'brass','bravo','brick','bride','brine','brink','brisk','broil','broom','brute',
    'buddy','buggy','bugle','bulky','bully','bunch','bunny','burly','burnt','bushy',
    'cable','cacao','camel','cameo','canon','cargo','carve','chalk','champ','chaos',
    'chart','chase','cheek','cheer','chick','chili','chill','chimp','chirp','chomp',
    'chord','chunk','churn','cinch','civic','clamp','clang','clank','clash','cleft',
    'clerk','click','cling','cloak','clock','clone','cloth','clove','clown','cluck',
    'clump','clung','cobra','cocoa','comic','cough','coupe','crack','cramp','crank',
    'crawl','crazy','creak','creek','creep','crept','crest','crisp','croak','crumb',
    'crust','cubic','cumin','curly','curry','cycle','daisy','dandy','decal','decay',
    'decoy','denim','diner','disco','ditch','ditto','dizzy','dodge','donor','donut',
    'dough','dozen','drank','dread','dried','drill','drone','drool','droop','drown',
    'druid','dummy','dwarf','dwell','eaten','ebony','eerie','eject','elder','elect',
    'elope','elves','email','ember','enjoy','envoy','epoch','erase','erode','erupt',
    'essay','ethic','evade','every','exile','fable','facet','faded','fairy','farce',
    'fatal','fault','fauna','fence','ferry','fetch','fever','fifth','fifty','filly',
    'finch','fishy','fizzy','flake','flank','flare','flask','fleet','flick','fling',
    'flint','flock','flora','floss','fluff','fluid','fluke','flung','flush','focal',
    'foggy','folly','forum','foyer','fraud','freak','friar','frill','frisk','frock',
    'frond','froze','fudge','fully','fungi','funky','furry','fussy','fuzzy','gamer',
    'gauze','gecko','genie','giant','giddy','gizmo','glade','gland','gleam','glide',
    'glint','gloat','gloom','gloss','glove','gnome','golem','goose','gorge','gouge',
    'gourd','grasp','gravy','graze','greed','grill','grime','grind','gripe','groom',
    'grout','growl','grunt','guava','guild','guise','gulch','gully','gumbo','gusty',
    'habit','hairy','halve','handy','hardy','hasty','hatch','haunt','haven','havoc',
    'hazel','heave','hedge','hefty','heist','helix','hello','hippo','hitch','hoard',
    'hobby','holly','honey','hotel','hound','hover','howdy','humid','humor','hunch',
    'husky','hutch','hyena','icing','idiom','igloo','index','irate','itchy','ivory',
    'jaunt','jazzy','jelly','jewel','jiffy','jolly','joust','juicy','jumbo','jumpy',
    'junky','kayak','kebab','kiosk','kitty','knack','kneel','knelt','knife','knock',
    'knoll','koala','lanky','lapel','lapse','larva','latch','lathe','leafy','leaky',
    'leash','ledge','lemur','lever','lilac','linen','lodge','lofty','logic','lolly',
    'loopy','lorry','lotus','lousy','lover','lucid','lumpy','lunar','lunge','lyric',
    'macaw','madam','mangy','mania','marsh','mason','mealy','meant','medal','mercy',
    'merge','merry','messy','metal','midst','mimic','mince','minty','minus','mirth',
    'miser','misty','moist','moody','moose','morph','mossy','motel','motor','motto',
    'mound','mourn','mover','mower','mucky','muddy','muggy','mulch','murky','mushy',
    'musty','nacho','naive','nanny','nasal','naval','needy','nerdy','newly','nicer',
    'niche','ninja','ninth','notch','nudge','nutty','nylon','oasis','octet','olive',
    'omega','onion','opera','orbit','order','otter','ounce','outdo','ozone','paddy',
    'panda','panic','pansy','parka','pasta','pasty','patch','patio','pearl','pecan',
    'peril','perky','pesky','petty','piano','picky','piety','piggy','pinch','pinky',
    'pious','piper','pitch','pivot','pixie','pizza','plaid','plank','pluck','plumb',
    'plume','plump','plunk','plush','poach','polka','polyp','poppy','porch','pouch',
    'pound','prank','prawn','prism','probe','prone','prowl','prune','pudgy','puffy',
    'pulse','punch','puppy','pushy','quack','quail','quake','qualm','quart','query',
    'queue','quill','quilt','quirk','quota','rainy','rally','ranch','raven','razor',
    'recap','recur','reign','relic','repay','rerun','retro','rhino','rhyme','ridge',
    'rifle','rigid','ripen','roach','roast','robin','robot','rodeo','roomy','rotor',
    'rover','rowdy','ruddy','rumor','rusty','salad','salsa','salty','sassy','saucy',
    'sauna','savor','savvy','scald','scaly','scant','scarf','scary','scoff','scold',
    'scone','scoop','scoot','scope','scorn','scowl','scram','scrub','scuba','sedan',
    'seize','serum','seven','shady','shaft','shaky','shard','shark','shave','sheen',
    'sheep','shiny','shone','shove','shown','showy','shred','shrug','shush','siege',
    'sieve','sigma','silky','singe','sixth','sixty','skier','skimp','skirt','skunk',
    'slant','slash','sleek','slept','slimy','sling','slosh','sloth','slurp','slush',
    'smack','smash','smear','smell','smelt','smirk','smith','smock','smoky','snack',
    'snarl','sneer','sniff','snore','snort','snout','snowy','snuck','snuff','soapy',
    'sober','soggy','sonar','spade','speck','spell','spent','spice','spicy','spike',
    'spiky','spiny','splat','spoil','spoke','spoof','spook','spout','spunk','squat',
    'squid','staff','stair','stamp','stark','stash','stave','steep','stiff','stilt',
    'sting','stink','stint','stoic','stoke','stomp','stony','stoop','stork','stout',
    'straw','stump','stung','stunk','stunt','suave','suite','sulky','sunny','sushi',
    'swamp','swank','swarm','swept','swipe','swoop','sworn','swung','tabby','taboo',
    'tacky','taffy','talon','tangy','taper','tapir','tardy','tasty','taunt','tawny',
    'teary','tease','teddy','teeth','tempo','tenth','tepid','theft','theme','thief',
    'thigh','thumb','thump','tiara','tidal','timid','tipsy','titan','today','tonic',
    'tooth','topaz','torch','totem','towel','toxic','trait','tramp','trawl','treat',
    'trend','troll','truce','trunk','tulip','tuner','turbo','twang','tweak','tweet',
    'twine','twirl','udder','uncut','undid','undue','unfit','unify','unity','upper',
    'usage','usher','utter','vague','valor','valve','vault','vegan','venue','verge',
    'vigor','vinyl','viola','viper','virus','visor','vista','vivid','vocal','vogue',
    'vouch','vowel','wacky','wafer','wager','waltz','waver','wedge','weigh','whale',
    'wheat','wheel','whelp','whiff','whine','whiny','whirl','whisk','whoop','widow',
    'width','wield','wince','winch','windy','wiper','wispy','witty','woken','wound',
    'woven','wrath','wreck','wrist','yearn','yeast','yummy','zesty','zippy',
    // 6-letter words
    'abacus','accent','acting','adrift','advent','adverb','aflame','afloat','agenda','alight',
    'almond','alpine','amulet','anthem','anyhow','apathy','appeal','arcade','archer','arctic',
    'ardent','armpit','arrest','artery','asylum','attain','avatar','avenue','awhile','badger',
    'ballad','bamboo','banana','bandit','banner','banter','barber','barrel','basket','beacon',
    'beagle','beaver','bedbug','beetle','begone','behalf','behold','bestow','betray','biceps',
    'bikini','binder','bisect','bistro','blazer','blight','blonde','bobcat','boring','borrow',
    'botany','bovine','bowtie','breath','breeze','brunch','bubble','buckle','buffet','bundle',
    'bunker','burger','burrow','bushel','butler','buzzer','bypass','cactus','campus','candle',
    'canine','cannon','canopy','canyon','carbon','career','carpet','carrot','cashew','casket',
    'catnip','cattle','cavern','cement','censor','cereal','chalet','chapel','cheery','cheese',
    'cherry','chilly','chubby','cinema','circus','client','climax','clique','closet','cobweb',
    'coffee','collar','compel','copper','costly','cotton','cougar','county','cousin','cowboy',
    'coyote','cranky','crayon','crispy','critic','crouch','cruise','crunch','crusty','crying',
    'cuckoo','cuddle','curfew','cursor','cutlet','cutter','dahlia','dancer','daring','dazzle',
    'decent','decree','deduct','deepen','define','delete','deluxe','dental','depart','deploy',
    'deputy','desert','device','devour','dialog','diesel','digest','dinghy','dinner','disarm',
    'divine','doctor','domain','donkey','doodle','double','dragon','dreamy','drowsy','duffel',
    'dugout','duster','easily','eating','effect','effort','eighty','eleven','embark','emblem',
    'employ','encode','encore','endure','enrich','entity','equate','evolve','exceed','excite',
    'exhale','exotic','expert','expire','export','expose','fabric','facade','facial','falcon',
    'faucet','favour','feeble','ferret','fervor','fiasco','fiddle','figure','finale','fiscal',
    'flavor','fleece','flinch','floppy','floral','fluent','flurry','fodder','fondue','forgot',
    'fossil','fridge','frosty','fumble','fusion','gallon','gallop','garage','garlic','garnet',
    'gasket','gather','gazebo','gender','gerbil','geyser','giggle','ginger','glider','glossy',
    'goblet','goblin','gopher','gossip','grassy','gravel','greasy','grubby','guitar','gutter',
    'hamlet','hammer','hamper','hangar','hassle','hearty','heater','helmet','hermit','hiccup',
    'hijack','hinder','hockey','hollow','homage','hoodie','humble','hummus','hunger','hungry',
    'hurdle','hurray','hustle','hybrid','icicle','impish','import','impose','inborn','indoor',
    'infant','inform','inhale','inject','injury','insert','insult','intend','intent','invent',
    'invite','itself','jaguar','jersey','jingle','jockey','jogger','jumble','jumper','junior',
    'kennel','kernel','kettle','kidney','ladder','lagoon','laptop','lately','lavish','lawful',
    'lawyer','league','legacy','legend','length','lesson','lichen','likely','limber','linear',
    'lining','liquid','litter','lively','lizard','locate','locker','locust','lonely','loofah',
    'lounge','loving','luxury','magnet','mallet','mammal','manage','marble','market','marrow',
    'mascot','meadow','medium','mellow','memoir','memory','menace','merely','midday','misfit',
    'mitten','mobile','modern','modest','moment','monkey','morsel','mostly','motive','mousse',
    'muffin','mumble','murmur','museum','muster','mutiny','mutter','muzzle','myself','mystic',
    'napkin','nearly','nephew','nibble','nicely','nickel','nimble','nobody','noodle','notion',
    'nougat','novice','number','nutmeg','oblong','obtain','occupy','offset','online','orange',
    'orchid','outfit','outlaw','output','outrun','oxygen','paddle','pallet','pantry','papaya',
    'parade','parcel','pardon','pastry','patron','peanut','pebble','pellet','pencil','people',
    'pepper','period','permit','person','petrol','pewter','phrase','pickle','picnic','pigeon',
    'piglet','pillow','planet','plaque','pledge','plenty','plunge','podium','poetic','polish',
    'pollen','poncho','potato','prayer','prefer','prince','profit','prompt','propel','proven',
    'puddle','puffin','pulley','pumice','punish','puppet','pursue','python','quench','quiver',
    'rabbit','racket','radish','raffle','ragged','raisin','random','rapper','rarely','ravine',
    'reader','really','redeem','reduce','refund','regret','relief','relish','remedy','remote',
    'resume','retail','retire','riddle','ripple','ritual','robust','rodent','roller','rookie',
    'rotate','rubber','rubble','rudder','runway','safari','salmon','salute','sandal','sanity',
    'satire','saucer','scarce','scheme','scorch','scream','script','scroll','sculpt','seller',
    'senior','sensor','sequel','shadow','shaggy','shiver','shovel','shrimp','shrink','sickle',
    'sierra','simmer','single','sizzle','skinny','slalom','sleepy','sleeve','sleigh','slider',
    'slogan','sloppy','slowly','sludge','slurry','smudge','snazzy','sneaky','sneeze','snitch',
    'snooze','soccer','socket','solemn','sorbet','sorrow','speedy','sphinx','spiral','splash',
    'spleen','sponge','spooky','spouse','sprain','sprout','squash','squeak','squint','squirm',
    'stance','starry','static','stench','stereo','sticky','stingy','stitch','stocky','stolen',
    'stormy','strand','streak','stride','strike','strive','stroll','studio','sturdy','subtle',
    'suburb','subway','sudden','suffix','sulfur','summit','sundae','sunset','superb','supper',
    'surfer','survey','swampy','sweaty','swivel','syrupy','tackle','tactic','tailor','talcum',
    'tamale','tangle','tanker','tattoo','tavern','teacup','teapot','tennis','thatch','thirst',
    'thirty','thrash','thrift','thrill','thrive','throng','thrown','tickle','tiptoe','toasty',
    'toddle','toffee','tomato','toucan','toward','tremor','trench','trendy','tricky','tropic',
    'trowel','tuxedo','twelve','twenty','twitch','tycoon','umpire','unbolt','uneven','unfold',
    'unhook','unjust','unlock','unpack','unseen','unveil','unwind','upbeat','upheld','uplift',
    'uproar','upside','upward','urchin','utmost','vacuum','vanish','vanity','velvet','vendor',
    'verbal','vessel','viking','violet','violin','visual','voyage','waffle','waiter','walnut',
    'walrus','warmth','wasabi','weasel','weekly','weight','whimsy','wicked','wiggle','willow',
    'window','winner','wintry','wisdom','wizard','wobble','wombat','wooden','woolly','worthy',
    'wreath','wrench','writer','yogurt','zealot','zenith','zigzag','zombie',
];

const UNSCRAMBLE_EXPERT_WORDS = [
    // 7-letter words
    'abdomen','abolish','academy','acclaim','acrobat','adapter','admiral','airport',
    'alchemy','algebra','amateur','ammonia','amnesia','angelic','antique','apology',
    'apparel','apricot','aquatic','archery','arrival','attempt','attract','avocado',
    'awkward','baggage','balcony','balloon','bandage','banquet','bargain','bathtub',
    'battery','bedrock','believe','bicycle','biology','biscuit','blanket','blossom',
    'bonfire','boulder','bouquet','brownie','buffalo','cabbage','caramel','caravan',
    'cartoon','cascade','catalog','cavalry','chariot','cheetah','chimney','chowder',
    'citizen','classic','cockpit','coconut','commute','compass','conquer','costume',
    'cottage','cricket','crimson','crowbar','crucial','cupcake','dentist','deposit',
    'desktop','dessert','diagram','diamond','diploma','dolphin','dungeon','eardrum',
    'earring','eclipse','elastic','elegant','embassy','emerald','emperor','enchant',
    'equator','erosion','exhibit','express','extinct','feather','fiction','firefly',
    'fireman','fishing','foliage','foreign','forever','formula','fortune','freckle',
    'freezer','furnace','garment','gazelle','genuine','giraffe','glacier','glimmer',
    'glimpse','glitter','gondola','gorilla','gourmet','grammar','granite','griddle',
    'grocery','gumdrop','gymnast','habitat','haircut','halfway','hallway','hammock',
    'hamster','handbag','harmony','harpoon','hatchet','heroine','highway','hilltop',
    'horizon','hydrant','iceberg','immense','inherit','initial','inquiry','inspect',
    'ironing','jasmine','javelin','jewelry','karaoke','ketchup','keyhole','kingdom',
    'kitchen','ladybug','lanyard','lasagna','laundry','leopard','lobster','lowland',
    'lullaby','mailbox','massive','melodic','mermaid','miracle','monarch','mustard',
    'octopus','orbital','orchard','organic','ostrich','outrage','pageant','pancake',
    'panther','parasol','peacock','pelican','penguin','perfume','pilgrim','plumber',
    'polygon','popcorn','prairie','pretzel','pudding','pumpkin','pyramid','quarrel',
    'raccoon','rainbow','recycle','reptile','rhubarb','robotic','sardine','satchel',
    'scenery','scholar','seaweed','skyline','slipper','soldier','sparkle','sparrow',
    'spatula','speaker','spinach','tadpole','tempest','thimble','thunder','tornado',
    'tractor','tragedy','trilogy','trumpet','tsunami','tumbler','uniform','unusual',
    'vanilla','vehicle','venture','veranda','verdict','vibrant','victory','vinegar',
    'virtual','volcano','weekend','whistle','wildcat','zealous',
    // 8-letter words
    'abstract','accuracy','acoustic','activate','actually','addition','adequate','adhesive',
    'adjacent','adoption','adorable','advocate','aerobics','airplane','alliance','almighty',
    'alphabet','aluminum','ambition','amethyst','analysis','ancestor','anecdote','animated',
    'annually','anteater','antelope','antidote','appetite','applause','aquarium','armchair',
    'aromatic','asteroid','athletic','attorney','audition','backbone','backpack','backyard',
    'bacteria','bankrupt','barbecue','baritone','barnacle','baroness','bathroom','beginner',
    'behavior','beverage','bewilder','blizzard','blockade','bluebird','boldness','bookcase',
    'bookmark','boutique','bracelet','broccoli','brochure','bungalow','calendar','campfire',
    'campsite','canister','cardigan','carnival','carousel','cashmere','cassette','catapult',
    'cauldron','cemetery','ceremony','champion','charcoal','charisma','cheerful','chemical',
    'chestnut','chipmunk','cinnamon','circular','civilian','clarinet','clothing','coliseum',
    'colorful','comedian','composer','computer','conclude','concrete','confetti','consumer',
    'contract','convince','cookbook','corridor','coverage','creature','crossbow','cucumber',
    'cupboard','cylinder','daybreak','daydream','daylight','debating','decorate','dedicate',
    'delicate','diameter','dinosaur','disaster','dispatch','doghouse','domestic','doorbell',
    'doorknob','doorstep','doughnut','downhill','downtown','driveway','duckling','dumpling',
    'dynamite','earphone','eggplant','elephant','elevator','endanger','engineer','envelope',
    'equation','espresso','estimate','everyday','exchange','explorer','fabulous','faithful',
    'fearless','festival','fireball','firework','fishbowl','flagpole','flamingo','flexible',
    'flotilla','flounder','flourish','football','forecast','forehead','forklift','fortress',
    'fountain','freshman','frontier','fullness','gardener','gargoyle','gemstone','geometry',
    'gigantic','glorious','goodwill','gorgeous','graceful','gradient','grandson','graphite',
    'greenery','greeting','guardian','handbook','haystack','headband','hedgehog','heirloom',
    'heritage','highland','historic','homemade','homework','honeybee','humanity','humidity',
    'hydrogen','identity','illusion','impolite','incident','infinite','informal','innocent',
    'insomnia','instinct','insulate','interval','invasion','inventor','jamboree','jealousy',
    'jetliner','joystick','jubilant','junction','kangaroo','keyboard','kickball','kilogram',
    'kindness','knapsack','knitting','landmark','laughter','lavender','leftover','lemonade',
    'lifeboat','lifetime','linguine','lipstick','literacy','luminous','macaroni','magazine',
    'magician','magnetic','majestic','mandolin','marathon','marigold','mattress','meatball',
    'mechanic','membrane','midnight','mischief','misplace','mobility','moccasin','molecule',
    'monument','moonbeam','mosquito','multiply','mushroom','mustache','narrator','navigate',
    'necklace','neighbor','nonsense','notebook','novelist','numerous','nutrient','obstacle',
    'occasion','offering','omelette','operator','opponent','optimism','ornament','outdoors',
    'overcome','overlook','overtime','pandemic','panorama','parakeet','parmesan','passport',
    'password','pavement','pedigree','pendulum','pentagon','petition','pharmacy','pheasant',
    'physical','pinecone','pinwheel','pipeline','platypus','playtime','pleasant','portrait',
    'postcard','precious','predator','princess','priority','producer','prologue','prophecy',
    'prospect','provider','puppetry','quadrant','quantity','question','radiator','railroad',
    'raindrop','rainfall','recorder','reindeer','relative','reliable','renowned','republic',
    'ricochet','roadside','rosemary','rotation','sailboat','sandwich','sapphire','scaffold',
    'scissors','scorpion','seashell','seashore','sergeant','shamrock','shoelace','sidewalk',
    'skeleton','skydiver','smoothie','snowball','softball','solitude','sombrero','songbird',
    'sorcerer','souvenir','spectrum','splendid','sprinkle','squirrel','starfish','stubborn',
    'suitcase','sunlight','sunshine','surprise','suspense','swimsuit','sycamore','symphony',
    'tapestry','teaspoon','terrific','textbook','thankful','thriller','tortoise','township',
    'treasure','tricycle','trombone','tropical','tutorial','twilight','umbrella','uncommon',
    'universe','unlikely','upstairs','vacation','velocity','vertical','vineyard','wardrobe',
    'waterway','werewolf','wildlife','windmill','windpipe','wingspan','wishbone','wondrous',
    'workshop','wrestler','yearbook','yodeling','zucchini',
    // 9-letter words
    'absurdity','accordion','adjective','adulthood','affection','aftermath','alertness','alligator',
    'allowance','ambulance','amphibian','amusement','animation','anthology','anxiously','appliance',
    'arbitrary','architect','armadillo','artichoke','ascending','assistant','astronaut','authentic',
    'autograph','avalanche','ballerina','barricade','beanstalk','belonging','billboard','blackbird',
    'blueberry','blueprint','bookshelf','boomerang','brickwork','briefcase','brilliant','buckwheat',
    'bulldozer','bumblebee','butterfly','cafeteria','cardboard','carpenter','cartridge','casserole',
    'cathedral','celebrate','celebrity','challenge','chaperone','chemistry','chocolate','chopstick',
    'chronicle','classroom','clipboard','clockwork','commander','condition','confident','conscious',
    'continent','coriander','cornfield','countdown','courtyard','craftsman','cranberry','crocodile',
    'crossword','curiosity','dalmatian','dandelion','departure','detective','dormitory','dragonfly',
    'dreamland','driftwood','drumstick','eavesdrop','escalator','evergreen','explosion','fantastic',
    'farmhouse','fireplace','flowerbed','footprint','fragrance','frostbite','furniture','gladiator',
    'grassland','gratitude','graveyard','hairbrush','hamburger','handshake','handstand','headlight',
    'headphone','hibernate','honeycomb','houseboat','hurricane','interview','itinerary','jellyfish',
    'labyrinth','lifeguard','lightning','limousine','mannequin','marmalade','medallion','messenger',
    'migration','milkshake','mistletoe','moonlight','mouthwash','nightfall','nocturnal','orchestra',
    'outskirts','parchment','peninsula','periscope','pistachio','pitchfork','porcupine','potassium',
    'promenade','quicksand','riverbank','sanctuary','saxophone','scarecrow','scrapbook','seasoning',
    'shipwreck','slingshot','snowflake','snowstorm','spaghetti','staircase','starlight','steamboat',
    'stopwatch','submarine','sugarcane','sunflower','superhero','tarantula','telescope','thumbtack',
    'tightrope','toadstool','tolerance','turquoise','warehouse','waterfall','whirlpool','xylophone',
    'youngster',
    // 10-letter words
    'aggressive','atmosphere','blacksmith','brainstorm','buttermilk','camouflage','cannonball','cappuccino',
    'chandelier','chessboard','drawbridge','flashlight','floodlight','grapefruit','helicopter','lighthouse',
    'millennium','peppermint','playground','restaurant','silhouette','silverware','sketchbook','skyscraper',
    'stagecoach','strawberry','tambourine','toothpaste','trampoline','turtleneck','volleyball','watermelon',
    'woodpecker',
    // 11-letter words
    'caterpillar','cauliflower','handwriting','marshmallow','pomegranate','rattlesnake',
];
// libsodium-wrappers must be initialized before any voice encryption operations
sodium.ready.then(() => console.log('[BeastBot] ✅ libsodium-wrappers ready')).catch(e => console.error('[BeastBot] ❌ libsodium-wrappers init failed:', e.message));

// Pre-generate alarm beep once at startup so playback is from a buffer (no pipe timing issues)
let ALARM_OGG = null;
{
    const _chunks = [];
    const _proc = spawn('ffmpeg', ['-i', path.join(__dirname, 'alarm.mp3'), '-c:a', 'libopus', '-b:a', '128k', '-f', 'ogg', 'pipe:1']);
    _proc.stdout.on('data', c => _chunks.push(c));
    _proc.stderr.on('data', d => { const l = d.toString().trim().split('\n').pop(); if (l) console.log('[BeastBot] alarm-gen:', l); });
    _proc.on('error', e => console.error('[BeastBot] alarm-gen spawn failed:', e.message));
    _proc.stdout.on('end', () => {
        const buf = Buffer.concat(_chunks);
        if (buf.length > 0) { ALARM_OGG = buf; console.log(`[BeastBot] ✅ Alarm audio ready: ${buf.length} bytes`); }
        else console.error('[BeastBot] ❌ Alarm audio empty — libopus may be unavailable in ffmpeg');
    });
}

const TOKEN             = process.env.DISCORD_BOT_TOKEN;
const CHANNEL_IDS       = (process.env.SUPPORT_CHANNEL_ID || '').split(',').map(s => s.trim()).filter(Boolean);
const MOD_CHANNEL_ID    = process.env.MOD_CHANNEL_ID;
const MOD_ROLE_ID       = process.env.MOD_ROLE_ID || '874315329474555944';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const FIREBASE_PROJECT  = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY  = process.env.FIREBASE_API_KEY;
const STEAM_API_KEY              = process.env.STEAM_API_KEY;
const STEAM_ID                   = process.env.STEAM_ID || '76561198254213878';
const GOOGLE_SAFE_BROWSING_KEY   = process.env.GOOGLE_SAFE_BROWSING_KEY;
const OWNER_DISCORD_ID           = '392450364340830208';
const ANNOUNCE_TESTING_CHANNEL_ID = process.env.ANNOUNCE_TESTING_CHANNEL_ID || '1486021237548257330'; // #testing — approval queue for announcements
const WIDGET_APP_ID              = '1522610369640792086';
const WIDGET_BOT_TOKEN           = process.env.WIDGET_BOT_TOKEN;
const WIDGET_YT_API_KEY          = process.env.WIDGET_YOUTUBE_API_KEY;
const WIDGET_YT_CHANNEL          = 'UCPwd8BU-o5RvD0Osh6Z_4gQ';

if (!TOKEN || !ANTHROPIC_API_KEY || !FIREBASE_PROJECT || !FIREBASE_API_KEY || CHANNEL_IDS.length === 0) {
    console.error('[BeastBot] ❌  Missing required env vars.');
    process.exit(1);
}

// ── Party reactions (!party, ?party, /party, "Party!" app command) ───────────
// Animated emojis live on the TrueBeast server — re-upload + update IDs if any get deleted.
const PARTY_EMOJIS = [
    '<a:party:1559077992251002923>', '<a:partycat:1559078001759621130>', '🥳',
    '<a:f_duckyparty:1559078010064216174>', '<a:f_partycat:1559078019015114783>',
    '<a:da_blobdance:1559078027692998736>', '<a:da_dance:1559078036798832710>',
    '<a:dance:1559078046374297610>', '<a:Doggo_dance:1559078054817566720>',
    '<a:GGamongusdance:1474392791315386533>', '<a:f_dinodance:1559078066171551795>',
    '<a:vibedance:1559078076514574338>', '<a:da_dance2:1559078086941605950>',
];

// Reacts sequentially so the emojis land in order; skips any that fail (deleted emoji, etc.)
async function partyReact(msg) {
    let added = 0;
    for (const e of PARTY_EMOJIS) {
        try { await msg.react(e); added++; } catch (_) {}
    }
    return added;
}

// ── Latest update notes (shown via /bot-updates) ─────────────────────────────
const UPDATE_NOTES = [
    { name: '\uD83D\uDD14 Drops role', value: 'Grab the Drops role in the drops channel and you will be pinged the moment new TrueBeast merch goes on sale.' },
    { name: '🛍️ Merch drop countdowns', value: 'New merch can now be announced ahead of time on truebeast.io/merch with a live countdown, and it unlocks for everyone at the exact same moment.' },
    { name: '📱 Puzzle pocket on phones', value: 'Pocketed pieces no longer go missing when your phone reconnects, and there are Put one down / All buttons that drop pieces on clear table where you can see them.' },
    { name: '🧩 Puzzles start tidy', value: 'New puzzles lay their pieces out neatly round the frame, ready to go.' },
    { name: '🧹 Abandoned puzzles get cleared', value: 'Puzzles nobody started are removed after an hour empty, and barely-started ones after 3 days, so the lobby stays fresh. Shuffling also keeps matching pieces apart now.' },
    { name: '🎒 Puzzle pocket tidy-up', value: 'Your pocket now carries up to 5 pieces, stacked by your cursor with a counter showing how many you hold.' },
    { name: '🧩 Fairer puzzle sorting', value: 'Sorting pieces no longer lines up pieces that belong together. Sort tools mix them up so pieces never land next to their real neighbours.' },
    { name: '📺 One OBS link for every puzzle', value: 'Signed-in streamers get a single puzzle overlay link that follows them to whatever puzzle they join. Set it up in OBS once and never swap links again.' },
    { name: '🎁 Free cursor for puzzle accounts', value: 'Make a free account on truebeast.io and pick 1 special puzzle cursor to keep, animated ones included. Already have an account? Your pick is waiting in the puzzle settings.' },
    { name: '🧩 Multiplayer jigsaw puzzles', value: 'New on truebeast.io/games/puzzles: turn any picture into a jigsaw and solve it live with friends. Chat, custom cursors, hard mode, groups and OBS overlays included.' },
    { name: '🔐 Locked-down bot data', value: 'Beast Bot now signs in with its own account when it saves anything. Stats, streaks and giveaway entries can only be changed by the bot and the admins.' },
    { name: '🛡️ AutoMod now shows what was actually said', value: 'When AutoMod blocks a message, the mod log now shows the full message, the rule it broke, the word that matched and the channel.' },
    { name: '🔒 AutoMod hits now mean quarantine', value: 'Getting blocked by AutoMod once now quarantines you. The quarantine channel tells you exactly what you sent and why, and you can reply there to explain.' },
];

// ── Bot feature flags (loaded from Firestore botConfig/features every 5 min) ──
let botFeatures = {
    aiResponses:         true,
    discordCards:        true,
    bumpReminders:       true,
    rankUpNotifications: true,
    vcTracking:          true,
    welcomeMessages:     true,
    imposterGame:        true,
    traitorsGame:        true,
    escapeRoomGame:      true,
    pondFrogs:           true,
    casino:              true, // #casino economy + gambling panel (casino.js)
    sessions:            true, // #plan-a-session planned sessions panel (sessions.js)
    unscrambleGame:      true,
    instagramPreviews:   true,
    voiceStreaks:        true, // daily 30-min voice streaks (streaks.js)
    announceDrafts:      true, // approval-queue announcement automation
    nsfwDetection:       true, // self-hosted image content scanning (see loadNsfwModel/checkMessageForNsfwContent)
    recorder:            true, // /record multi-track voice recording (recorder.js)
};

// ── Unscramble Game ───────────────────────────────────────────────────────────
const UNSCRAMBLE_CHANNEL_ID = '1522112363090673684';
const unscrambleScores = new Map(); // userId → all-time points
let   _unscrambleLoaded = false;    // true once restored from backup, guards save
let   unscramblePuzzle  = null;     // { word, scrambled, messageId, startedAt } or null
let   unscrambleTimer         = null;     // setTimeout handle for next puzzle post
const unscrambleDuels        = new Map(); // duelId → duel state
const unscrambleExpertScores = new Map(); // userId → all-time expert solves
let   _unscrambleExpertLoaded = false;
const unscrambleWeeklyScores      = new Map(); // userId → this-week regular solves
const unscrambleExpertWeeklyScores = new Map(); // userId → this-week expert solves
let   _unscrambleWeekKey     = null;      // ISO week for weekly reset tracking
let   unscramblerOfWeekId    = null;      // current role holder
const UNSCRAMBLER_ROLE_ID    = '1524483752984842573';

// ── Imposter Game ─────────────────────────────────────────────────────────────
const IMPOSTER_CHANNEL_ID  = '1498354389356904628';
const IMP_MIN_PLAYERS      = 3;
const IMP_MAX_PLAYERS      = 12;
const IMP_LOBBY_TIMEOUT_MS = 15 * 60 * 1000;

// channelId → GameState
const imposterGames = new Map();
// userId → channelId (reverse lookup)
const imposterPlayerMap = new Map();

// Question pairs: everyone gets `real`, imposter gets `alt`
const IMPOSTER_QUESTIONS = [
    // Tier 1 — Standard
    { real: "What do you do when you can't sleep?",                                          alt: "What do you do when you're trying to avoid someone?" },
    { real: "What's the first thing you do in the morning?",                                 alt: "What's the first thing you do after a long day?" },
    { real: "Describe your dream holiday.",                                                   alt: "Describe your dream retirement." },
    { real: "What do you do when you're bored at work?",                                     alt: "What do you do when you're avoiding studying?" },
    { real: "What's something you'd bring on a camping trip?",                               alt: "What's something you'd bring on a long flight?" },
    { real: "What's a typical thing someone does at a house party?",                         alt: "What's a typical thing someone does at a work event?" },
    { real: "What would you grab first in a house fire?",                                    alt: "What's the first thing you pack when you move house?" },
    { real: "How do you cheer yourself up on a bad day?",                                    alt: "How do you reward yourself after finishing a big task?" },
    { real: "What's something kids do that adults secretly wish they could?",                alt: "What's something animals do that humans secretly envy?" },
    { real: "What do you say when you're caught doing something embarrassing?",              alt: "What do you say when you forget someone's name?" },
    { real: "Describe the perfect Sunday.",                                                   alt: "Describe the perfect sick day." },
    { real: "What's something everyone lies about on their CV?",                             alt: "What's something people exaggerate on a first date?" },
    { real: "What would you do if you had a week off with no responsibilities?",             alt: "What would you do if you won £5,000 right now?" },
    { real: "What's something people do to look busy when they're not?",                     alt: "What's something people do to impress someone they like?" },
    { real: "What's a red flag in a new flatmate?",                                          alt: "What's a red flag on a first date?" },
    { real: "What's the worst thing about flying economy?",                                  alt: "What's the worst thing about commuting by train?" },
    { real: "What would you do if you found a wallet full of cash?",                         alt: "What would you do if you found a stranger's phone unlocked?" },
    { real: "What do you always forget to pack on holiday?",                                 alt: "What do you always forget when you leave the house?" },
    { real: "What's something you pretend to like but actually hate?",                       alt: "What's something you pretend to understand but actually don't?" },
    { real: "How do you know a film will be bad before you watch it?",                       alt: "How do you know a restaurant will be bad before you eat there?" },
    { real: "What do people do at a wedding they regret the next day?",                      alt: "What do people do at a work Christmas party they regret the next day?" },
    { real: "What's something you'd say on a TV game show?",                                 alt: "What's something you'd say at a job interview?" },
    { real: "What do people do at the gym to look like they know what they're doing?",       alt: "What do people do at a networking event to look confident?" },
    { real: "What's something that sounds romantic but is actually annoying?",               alt: "What's something that sounds adventurous but is actually exhausting?" },
    { real: "What do people do in the first 10 minutes of a meeting?",                       alt: "What do people do in the first 10 minutes of a first date?" },
    { real: "What's something small that can ruin your whole day?",                          alt: "What's something small that can completely make your day?" },
    { real: "What does someone's house tell you about them?",                                alt: "What does someone's car tell you about them?" },
    { real: "What's the most useless thing you own that you can't throw away?",              alt: "What's the most useless thing you learned in school?" },
    { real: "What's something people always do at an airport?",                              alt: "What's something people always do at a music festival?" },
    { real: "What's the worst gift you could receive?",                                      alt: "What's the worst advice you could give someone?" },
    { real: "What's something people pretend is fine when it's not?",                        alt: "What's something people say they love but secretly hate?" },
    { real: "How do you know someone has money without them saying it?",                     alt: "How do you know someone is having a bad week without them saying it?" },
    { real: "What's the unwritten rule at a barbecue?",                                      alt: "What's the unwritten rule in a shared kitchen?" },
    { real: "What's a sign someone is about to do something stupid?",                        alt: "What's a sign someone is about to start an argument?" },
    { real: "What's something that makes you feel instantly old?",                           alt: "What's something that makes you feel instantly like a kid again?" },
    { real: "What does every friendship group have?",                                         alt: "What does every family have?" },
    { real: "What's something you said you'd stop doing but never did?",                     alt: "What's something you said you'd start doing and never did?" },
    { real: "What's the most British thing a person can do?",                                alt: "What's the most British thing someone can say?" },
    { real: "What does a person do right before a job interview?",                           alt: "What does a person do right before a big night out?" },
    { real: "What do people do when they're nervous on a date?",                             alt: "What do people do when they're trying not to laugh?" },
    { real: "What's something that felt like a big deal at 15 that's nothing now?",          alt: "What's something adults stress about that they'll laugh at in 10 years?" },
    { real: "What's the best excuse for being late?",                                         alt: "What's the best excuse for not replying to a text?" },
    { real: "What's a food that divides people?",                                             alt: "What's a film that divides people?" },
    { real: "What's something you'd expect to find in a teenager's bedroom?",                alt: "What's something you'd expect to find in an office break room?" },
    { real: "What do people say when they don't want to hang out but don't want to say no?", alt: "What do people say when they hate a gift but don't want to hurt feelings?" },
    { real: "What's something everyone does alone but would be embarrassed if caught?",      alt: "What's something everyone thinks but no one says out loud?" },
    { real: "What's the most satisfying sound in the world?",                                alt: "What's the most irritating sound in the world?" },
    { real: "How do you know when a party is going badly?",                                  alt: "How do you know when a date is going badly?" },
    { real: "What's something you do to waste time without realising?",                      alt: "What's something you do when you're procrastinating?" },
    { real: "What's one thing that would improve any job?",                                  alt: "What's one thing that would improve any relationship?" },
    { real: "What's something people do at a funeral that they shouldn't?",                  alt: "What's something people do at a wedding that they shouldn't?" },
    { real: "What's the most passive aggressive thing a person can do?",                     alt: "What's the most passive aggressive thing someone can put in a group chat?" },
    { real: "What's something that's technically legal but morally wrong?",                  alt: "What's something that's technically rude but everyone does anyway?" },
    { real: "What would you do if you woke up and it was the same day on repeat?",           alt: "What would you do if you knew today was your last day to do whatever you want?" },
    { real: "What's something a person does when they're trying too hard to fit in?",        alt: "What's something a person does when they're trying too hard to be unique?" },
    { real: "What's the most overrated experience in life?",                                 alt: "What's the most underrated experience in life?" },
    { real: "What do people always do at New Year's Eve parties?",                           alt: "What do people always do at birthday parties as adults?" },
    { real: "What's a habit that's disgusting but secretly everyone does it?",               alt: "What's a habit people have in private that they'd never admit to?" },
    { real: "What's something rich people say that poor people find hilarious?",             alt: "What's something old people say that young people find hilarious?" },
    { real: "What would you rename yourself if you had to?",                                  alt: "What would you rename your hometown if you could?" },
    // Tier 2 — Spicy
    { real: "What do people lie about most in relationships?",                               alt: "What do people lie about most to their friends?" },
    { real: "What's something everyone does after a breakup?",                               alt: "What's something everyone does after getting fired?" },
    { real: "What's something that becomes a red flag once you're older?",                   alt: "What's something that was attractive at 20 that's a red flag at 30?" },
    { real: "What do people do when they're drunk that they regret sober?",                  alt: "What do people do at 2am they regret in the morning?" },
    { real: "What's something people do on social media to get attention?",                  alt: "What's something people do in real life to get attention?" },
    { real: "What's the most dramatic thing people do after a breakup?",                     alt: "What's the most dramatic thing people do when they're angry?" },
    { real: "What's something guys do that women don't understand?",                         alt: "What's something women do that men don't understand?" },
    { real: "What's a thing people do in bed that's not sleep?",                             alt: "What's a thing people do at midnight alone?" },
    { real: "What do people say when they're flirting but want plausible deniability?",      alt: "What do people say when they're being sarcastic but mean it?" },
    { real: "What's the most scandalous thing that could happen at a family dinner?",        alt: "What's the most scandalous thing that could happen at an office party?" },
    { real: "What's something people do on a first date to seem more interesting than they are?", alt: "What's something people do in a job interview to seem more qualified than they are?" },
    { real: "What's something you'd say while hooking up with someone for the first time?",  alt: "What's something you'd say the first time you visit someone's house?" },
    { real: "What's an overshare on a first date?",                                          alt: "What's an overshare in a job interview?" },
    { real: "What's the most awkward thing about sleeping in someone else's bed?",           alt: "What's the most awkward thing about staying at someone's house for the first time?" },
    { real: "What's something men are embarrassed to admit they do?",                        alt: "What's something people are embarrassed to Google?" },
    { real: "What's a lie everyone tells in the early stages of dating?",                    alt: "What's a lie everyone tells in the first week of a new job?" },
    { real: "What's something people do differently when no one is watching?",               alt: "What's something people do differently when they're with someone they fancy?" },
    { real: "What makes you immediately attracted to someone?",                               alt: "What makes you immediately trust someone?" },
    { real: "What's the most awkward thing to walk in on?",                                  alt: "What's the most awkward thing to accidentally send to the wrong person?" },
    { real: "What do people say when they want to end a conversation but don't know how?",   alt: "What do people say when they want to leave a party but don't want to be rude?" },
    // Tier 3 — Adult
    { real: "What's something you'd only do after a few drinks?",                            alt: "What's something you'd only say after knowing someone a long time?" },
    { real: "What's the weirdest place you'd be willing to hook up?",                        alt: "What's the weirdest place you've had an important conversation?" },
    { real: "What's something you'd never do on a first date but might do on the third?",   alt: "What's something you'd never say to your boss but might say to a close colleague?" },
    { real: "What's something people do in the bedroom to set the mood?",                    alt: "What's something people do to wind down before sleep?" },
    { real: "What's a thing people Google in incognito mode?",                               alt: "What's a thing people delete from their browser history?" },
    { real: "What's something people fake in relationships?",                                alt: "What's something people fake in friendships?" },
    { real: "What's the most embarrassing thing you could accidentally moan?",               alt: "What's the most embarrassing thing you could accidentally say out loud?" },
    { real: "What's something that sounds sexual but isn't?",                                alt: "What's something that sounds violent but isn't?" },
    { real: "What do people do to feel sexy?",                                               alt: "What do people do to feel confident before a big moment?" },
    { real: "What's a body part people are secretly self-conscious about?",                  alt: "What's a personality trait people are secretly self-conscious about?" },
    { real: "What's the most unsexy thing someone can say during intimacy?",                 alt: "What's the most unsexy thing someone can say on a first date?" },
    { real: "What's something people text their ex at 3am?",                                 alt: "What's something people say when they're drunk and emotional?" },
    { real: "What's something couples fight about that's never actually about what it seems?", alt: "What's something friends fall out over that's never actually about what it seems?" },
    { real: "What's a dead giveaway that someone is bad in bed?",                            alt: "What's a dead giveaway that someone is bad at their job?" },
    { real: "What's something people do to avoid intimacy?",                                 alt: "What's something people do to avoid a difficult conversation?" },
    { real: "What do people say to end a situationship without saying it directly?",         alt: "What do people say to get out of plans without being honest?" },
    { real: "What's the difference between someone who's a great kisser and someone who isn't?", alt: "What's the difference between someone who's a great talker and someone who isn't?" },
    { real: "What's something people do differently with a new partner vs a long-term one?", alt: "What's something people do differently in a new job vs when they've been there a year?" },
    { real: "What's an excuse people use to get someone into their flat?",                   alt: "What's an excuse people use to extend a date that's going well?" },
    { real: "What's something that starts as a joke between two people but becomes something more?", alt: "What's something that starts as a work relationship but becomes something more?" },
];

// ── Traitors Game ─────────────────────────────────────────────────────────────
const TRT_CHANNEL_ID         = '1498657971994099825';
const TRT_MIN_PLAYERS        = 4;
const TRT_MAX_PLAYERS        = 20;
const TRT_LOBBY_TIMEOUT_MS   = 15 * 60 * 1000;
const TRT_DISCUSSION_MS      =  5 * 60 * 1000;
const TRT_VOTE_MS            =  3 * 60 * 1000;
const TRT_RECRUIT_MS         =  5 * 60 * 1000;

function trtGetTraitorCount(n) {
    if (n >= 15) return 3;
    if (n >= 9)  return 2;
    return 1;
}

const traitorGames     = new Map(); // channelId → GameState
const traitorPlayerMap = new Map(); // userId → channelId

const TRT_TEXT = {
    CASTLE_SLEEPS:   '🌙 The castle falls silent. The Traitors move through the shadows...',
    CASTLE_SAFE:     '🌅 The castle is safe — no one was found dead this morning.',
    FOUND_DEAD:      (name) => `🩸 The body of **${name}** was found at dawn. Another soul lost to the Traitors.`,
    DM_YOU_ARE_TRAITOR: (allies) => allies.length > 0
        ? `Your fellow Traitor${allies.length > 1 ? 's' : ''}: **${allies.join(', ')}**\n\nYou know who to trust. Hunt wisely.\n\n*Keep your role secret — sharing DMs violates game integrity.*`
        : `You are the **only Traitor**. You hunt alone.\n\n*Keep your role secret — sharing DMs violates game integrity.*`,
    DM_YOU_ARE_FAITHFUL: 'Find the Traitors and banish them before it\'s too late.\n\n*Keep your role secret — sharing DMs violates game integrity.*',
    DM_SHIELD:       'If the Traitors choose you tonight, their murder will fail. Keep this secret.',
    DM_RECRUIT_OFFER: (traitorName) => `**${traitorName}** wants you to join them as a Traitor.\n\n✅ **Accept** — you become a Traitor and hunt with them from next round.\n❌ **Decline** — you will be silenced. The Traitor cannot let you live with this knowledge.\n\n*You have 5 minutes to decide.*`,
    DM_RECRUIT_ACCEPTED: (targetName) => `**${targetName}** has joined your side. You now have an ally.`,
    DM_RECRUIT_DECLINED: (targetName) => `❌ **${targetName}** declined. The night passes safely.`,
    DM_NOW_TRAITOR:  (allies) => allies.length > 0
        ? `Your fellow Traitor${allies.length > 1 ? 's' : ''}: **${allies.join(', ')}**\n\nHunt together from the next round.`
        : 'You are now a Traitor. Hunt wisely from the next round.',
    DISCUSSION_START: '⚖️ Gather round the table. Discuss — who do you suspect?',
    DISCUSSION_3MIN:  '⏳ **3 minutes remaining** — make your case.',
    DISCUSSION_1MIN:  '⚡ **1 minute remaining** — wrap up your arguments!',
    DISCUSSION_30SEC: '🔔 **30 seconds!** The vote is coming.',
    BANISHED:        (name) => `🪓 The table has spoken. **${name}** has been banished from the castle.`,
    DEADLOCK:        '🤝 The vote is tied — no one is banished.',
    FAITHFUL_WIN:    '🏆 **THE FAITHFULS WIN!** All Traitors have been banished.',
    TRAITOR_WIN:     '🗡️ **THE TRAITORS WIN!** They now control the castle.',
    RESTART_NOTICE:  '⚠️ The Traitors game was interrupted by a bot restart. Any in-progress game has been lost. Run `/traitors start` to play again.',
};

// ── Escape Room Game ───────────────────────────────────────────────────────────
const ESCAPE_CHANNEL_ID    = '1517318620395470969';
const ESC_MAX_PLAYERS      = 10;
const ESC_LOBBY_TIMEOUT_MS = 15 * 60 * 1000;
const ESC_TIME_LIMIT_MS    = 25 * 60 * 1000;
const ESC_ROOM_COUNT       = 4;

const escapeGames      = new Map(); // channelId → GameState
const escapePlayerMap  = new Map(); // userId → channelId

const ESC_THEMES = [
    { name: 'The Forgotten Library',     emoji: '📚', color: 0x6b4423, intro: 'Dust hangs thick in the air. The door behind you has sealed shut — the only way out is through.',  loot: ['a brass bookmark', 'a torn page', 'a wax-sealed letter', 'an old library card'] },
    { name: "The Mad Alchemist's Lab",   emoji: '🧪', color: 0x22c55e, intro: 'Bubbling vials line the shelves. Something hisses behind a locked cabinet.',                        loot: ['a vial of green liquid', 'a singed lab notebook', 'a copper gear', 'a cracked beaker'] },
    { name: 'The Sunken Pirate Ship',    emoji: '🏴‍☠️', color: 0x0ea5e9, intro: 'Water laps at your ankles. The ship groans — it will not hold forever.',                          loot: ['a tarnished doubloon', 'a torn sea chart', 'a rusted cutlass', 'a barnacled compass'] },
    { name: 'The Haunted Manor',         emoji: '🕯️', color: 0x7c0a02, intro: 'The candles flicker, though there is no wind. Something is watching from the portraits.',            loot: ['a silver locket', 'a moth-eaten diary', 'a cracked mirror shard', 'a black feather quill'] },
    { name: 'The Derelict Space Station', emoji: '🛰️', color: 0x7c3aed, intro: 'Emergency lights pulse red. Life support is failing — every second counts.',                       loot: ['a coolant cell', 'a cracked data chip', 'an oxygen canister', 'a torn crew manifest'] },
];

const ESC_RIDDLES = [
    { q: 'I speak without a mouth and hear without ears. I have no body, but I come alive with wind. What am I?',                              options: ['An echo', 'A ghost', 'A shadow', 'A whisper'],         correct: 0 },
    { q: 'The more you take, the more you leave behind. What am I?',                                                                            options: ['Time', 'Footsteps', 'Memories', 'Sand'],               correct: 1 },
    { q: 'I have keys but no locks, space but no room. You can enter but never go inside. What am I?',                                          options: ['A piano', 'A map', 'A keyboard', 'A house'],           correct: 2 },
    { q: 'What has a heart that doesn\'t beat?',                                                                                                 options: ['A clock', 'An artichoke', 'A robot', 'A statue'],      correct: 1 },
    { q: 'The person who makes it sells it. The person who buys it never uses it. The person who uses it never sees it. What is it?',           options: ['A coffin', 'A candle', 'A key', 'A map'],               correct: 0 },
    { q: 'What can travel around the world while staying in a corner?',                                                                         options: ['A spider', 'A stamp', 'The wind', 'A clock'],          correct: 1 },
    { q: 'I am taken from a mine and shut up in a wooden case, from which I am never released, yet almost everyone uses me. What am I?',        options: ['Coal', 'A pencil lead', 'Gold', 'Iron'],               correct: 1 },
    { q: 'What gets wetter the more it dries?',                                                                                                  options: ['A sponge', 'A towel', 'Rain', 'A cloud'],              correct: 1 },
    { q: 'I am not alive, but I grow. I don\'t have lungs, but I need air. What am I?',                                                          options: ['Fire', 'A plant', 'A crystal', 'A virus'],             correct: 0 },
    { q: 'What has many teeth but cannot bite?',                                                                                                 options: ['A saw', 'A comb', 'A zipper', 'A gear'],               correct: 1 },
    { q: 'What is black and white, and read all over?',                                                                                          options: ['A penguin', 'A zebra', 'A skunk', 'A newspaper'],      correct: 3 },
    { q: 'Forward I am heavy, but backward I am not. What am I?',                                                                                options: ['TON', 'LOG', 'TAP', 'BAR'],                            correct: 0 },
];

const ESC_CIPHER_WORDS = ['SHADOW', 'COMPASS', 'LANTERN', 'WHISPER', 'ANCHOR', 'PHANTOM', 'CRYPT', 'BEACON', 'RELIC', 'ECHO', 'VOYAGE', 'ORACLE'];

const ESC_SEQUENCE_SYMBOLS = ['🔺', '🔵', '🟩', '🟡', '🟣'];

const ESC_WARD_SETS = [
    { clue: 'Only the bird that hunts in total darkness, guided by sound alone, may pass.', options: ['🦉', '🦅', '🐦', '🦆', '🦢'], correct: 0, name: 'OWL' },
    { clue: 'Only the season that comes right after the one when leaves fall may pass.',    options: ['🌸', '☀️', '🍂', '❄️', '🌧️'], correct: 3, name: 'WINTER' },
    { clue: 'Only the sea creature with three hearts and eight arms may pass.',             options: ['🐙', '🦈', '🐳', '🐬', '🦀'], correct: 0, name: 'OCTOPUS' },
    { clue: 'Only the object that locks a secret away — not the one that opens it — may pass.', options: ['🔑', '🗝️', '🔒', '📜', '⚙️'], correct: 2, name: 'LOCK' },
    { clue: 'Only the largest land animal — the one famous for never forgetting — may pass.', options: ['🐘', '🦅', '🐢', '🦊', '🐬'], correct: 0, name: 'ELEPHANT' },
    { clue: 'Only the storm that is too cold to fall as rain may pass.',                    options: ['🌧️', '⛈️', '❄️', '🌫️', '🌪️'], correct: 2, name: 'BLIZZARD' },
];

// Knights-and-knaves witness puzzles. Each template's truth-assignment was brute-forced
// across all 8 true/false combinations to confirm exactly ONE consistent solution exists —
// no puzzle here can be "unfair" because the answer was verified, not hand-waved.
const ESC_WITNESS_NAMES = ['Mira', 'Tobias', 'Greta', 'Felix', 'Sana', 'Dorian', 'Wren', 'Callum', 'Isla', 'Magnus'];

const ESC_WITNESS_TEMPLATES = [
    {
        rule: 'Exactly one of the three is lying — the other two always tell the truth.',
        build: (n) => [
            `**${n[0]}** says: "${n[1]} is lying."`,
            `**${n[1]}** says: "I am telling the truth."`,
            `**${n[2]}** says: "${n[0]} is lying."`,
        ],
        question: 'Who is lying?',
        answerIndex: 0,
    },
    {
        rule: 'Exactly one of the three tells the truth — the other two are lying.',
        build: (n) => [
            `**${n[0]}** says: "${n[2]} tells the truth."`,
            `**${n[1]}** says: "${n[0]} is lying."`,
            `**${n[2]}** says: "${n[1]} is lying."`,
        ],
        question: 'Who is telling the truth?',
        answerIndex: 1,
    },
    {
        rule: 'Exactly two of the three tell the truth — one is lying.',
        build: (n) => [
            `**${n[0]}** says: "I am telling the truth."`,
            `**${n[1]}** says: "${n[2]} is lying."`,
            `**${n[2]}** says: "${n[0]} is lying."`,
        ],
        question: 'Who is lying?',
        answerIndex: 2,
    },
    {
        rule: 'Exactly two of the three tell the truth — one is lying.',
        build: (n) => [
            `**${n[0]}** says: "I am telling the truth."`,
            `**${n[1]}** says: "${n[0]} is lying."`,
            `**${n[2]}** says: "${n[1]} is telling the truth."`,
        ],
        question: 'Who is lying?',
        answerIndex: 0,
    },
];

const ESC_PUZZLE_TYPES      = ['vault', 'cipher', 'riddle', 'sequence', 'ward', 'blackbox', 'witness'];
const ESC_PUZZLE_TYPES_COOP = [...ESC_PUZZLE_TYPES, 'split']; // 'split' needs 2+ players to DM half a clue each — co-op only

// ── In-memory state ───────────────────────────────────────────────────────────
// Queue of unanswered questions waiting for a button click:
//   questionId -> { question, askerId, askerTag, channelId, messageId }
const questionQueue = new Map();

// Active answering session per DM channel (one at a time):
//   dmChannelId -> { questionId, question, askerId, askerTag, channelId, messageId, state, answer? }
const activeSession = new Map();

// Conversation history per user (for context-aware replies):
//   userId -> [{ role: 'user'|'assistant', content: string }, ...]
const conversationHistory = new Map();
const MAX_HISTORY_EXCHANGES = 6; // keep last 6 back-and-forths (12 messages)

function getHistory(userId) {
    return conversationHistory.get(userId) || [];
}

function appendHistory(userId, userMessage, assistantMessage) {
    const history = getHistory(userId);
    history.push({ role: 'user', content: userMessage });
    history.push({ role: 'assistant', content: assistantMessage });
    // Trim to last MAX_HISTORY_EXCHANGES exchanges
    const maxMessages = MAX_HISTORY_EXCHANGES * 2;
    if (history.length > maxMessages) history.splice(0, history.length - maxMessages);
    conversationHistory.set(userId, history);
    scheduleAiHistorySave();
}

let _aiHistoryTimer = null;
function scheduleAiHistorySave() {
    // AI history is captured in the Discord backup every 60s — no Firestore write needed
    if (_aiHistoryTimer) return;
    _aiHistoryTimer = setTimeout(() => { _aiHistoryTimer = null; }, 60000);
}

function makeQuestionId() {
    return `q${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
}

// ── Firestore ────────────────────────────────────────────────────────────────

async function firestoreSet(collection, docId, data) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/${collection}/${docId}?key=${FIREBASE_API_KEY}`;
    const fields = {};
    for (const [k, v] of Object.entries(data)) {
        if (typeof v === 'number') fields[k] = { integerValue: String(v) };
        else fields[k] = { stringValue: String(v) };
    }
    try {
        await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
    } catch (e) { console.error(`[BeastBot] firestoreSet ${collection}/${docId} failed:`, e.message); }
}

async function firestoreGet(collection, docId) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/${collection}/${docId}?key=${FIREBASE_API_KEY}`;
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const data = await res.json();
        if (!data.fields) return null;
        const result = {};
        for (const [k, v] of Object.entries(data.fields)) {
            result[k] = v.integerValue ? Number(v.integerValue) : v.stringValue || '';
        }
        return result;
    } catch (e) { return null; }
}

// Partial update of a single string field — never touches other fields on the doc
// (a mask-less PATCH would silently delete them, see firestoreSet above).
async function firestoreMergeStringField(collection, docId, field, value) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/${collection}/${docId}?updateMask.fieldPaths=${field}&key=${FIREBASE_API_KEY}`;
    try {
        await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { [field]: { stringValue: value } } }) });
    } catch (e) { console.error(`[BeastBot] firestoreMergeStringField ${collection}/${docId}.${field} failed:`, e.message); }
}

// ── Announcements v2: select menu interactions ─────────────────────────────
// Config for each dropdown is written by the admin panel to botConfig/announceSelect_<blockId>
// when the announcement is sent/edited (that's the one collection this bot can read — see CLAUDE.md).
async function handleAnnounceSelect(interaction) {
    const blockId = interaction.customId.slice('announce:select:'.length);
    const doc = await firestoreGet('botConfig', `announceSelect_${blockId}`);
    if (!doc?.config) { await interaction.reply({ content: '❌ This menu is no longer configured.', ephemeral: true }); return; }
    let cfg;
    try { cfg = JSON.parse(doc.config); } catch (e) { await interaction.reply({ content: '❌ This menu is misconfigured.', ephemeral: true }); return; }

    const selectedIds = new Set(interaction.values);
    const member = interaction.member;
    const lines = [];
    let responses = null;

    // Role options are synced against the full current selection rather than only reacting to
    // what was just clicked — deselecting an option (or clearing the dropdown, min_values: 0)
    // removes the role, which is how Discord's own select menu UI actually lets you "toggle" one.
    const roleOptions = (cfg.options || []).filter((o) => o.action === 'role' && o.roleId);
    if (member) {
        for (const opt of roleOptions) {
            const shouldHave = selectedIds.has(opt.id);
            const has = member.roles.cache.has(opt.roleId);
            if (shouldHave === has) continue;
            try {
                if (shouldHave) {
                    await member.roles.add(opt.roleId);
                    lines.push(opt.ackMessage || `✅ Added **${opt.label}**`);
                } else {
                    await member.roles.remove(opt.roleId);
                    lines.push(`✅ Removed **${opt.label}**`);
                }
            } catch (e) {
                lines.push(`❌ Couldn't update **${opt.label}**: ${e.message}`);
            }
        }
    }

    const chosen = (cfg.options || []).filter((o) => o.action !== 'role' && selectedIds.has(o.id));
    for (const opt of chosen) {
        if (opt.action === 'response') {
            if (!responses) responses = doc.responses ? JSON.parse(doc.responses) : {};
            responses[interaction.user.id] = { optionId: opt.id, label: opt.label, ts: Date.now() };
            lines.push(opt.ackMessage || `✅ Recorded: **${opt.label}**`);
        } else if (opt.action === 'page') {
            lines.push(opt.pageContent || '*(no content set)*');
        } else {
            lines.push(opt.ackMessage || `You selected **${opt.label}**`);
        }
    }

    if (responses) await firestoreMergeStringField('botConfig', `announceSelect_${blockId}`, 'responses', JSON.stringify(responses));

    await interaction.reply({ content: (lines.join('\n\n') || '✅ Done.').slice(0, 1900), ephemeral: true });
}

// ── VIP helpers ───────────────────────────────────────────────────────────────

// Returns true if the member currently holds any VIP-qualifying role.
function memberHasVipQualification(member) {
    if (member.premiumSinceTimestamp) return true; // server booster
    if (TWITCH_SUB_ROLES.some(r => member.roles.cache.has(r.id))) return true;
    if (YT_MEMBER_ROLES.some(r => member.roles.cache.has(r.id))) return true;
    return false;
}

// Adds or removes the VIP role based on current member roles. That's all it does right now.
// When perk roles are added later (see VIP_PERK_ROLES), tier tracking will come in alongside this.
async function syncVipRole(member) {
    if (!VIP_ROLE_ID) return;
    try {
        const qualifies = memberHasVipQualification(member);
        if (qualifies && !member.roles.cache.has(VIP_ROLE_ID)) {
            await member.roles.add(VIP_ROLE_ID);
        } else if (!qualifies && member.roles.cache.has(VIP_ROLE_ID)) {
            await member.roles.remove(VIP_ROLE_ID);
        }
    } catch (e) {
        console.error(`[BeastBot] syncVipRole failed for ${member.id}:`, e.message);
    }
}

// Returns the highest Twitch tier the member currently has (0 = none).
function getMemberTwitchTier(member) {
    const active = TWITCH_SUB_ROLES.filter(r => member.roles.cache.has(r.id));
    return active.length ? Math.max(...active.map(r => r.tier)) : 0;
}

// Returns the highest YouTube tier the member currently has (0 = none).
function getMemberYoutubeTier(member) {
    const active = YT_MEMBER_ROLES.filter(r => member.roles.cache.has(r.id));
    return active.length ? Math.max(...active.map(r => r.tier)) : 0;
}

// Perk panel — empty for now; will render automatically once VIP_PERK_ROLES is populated.
// When that time comes, pass the member's highest tier across all sources as `maxTier`.
function buildVipPerkPanel(maxTier, memberRoleCache) {
    if (!VIP_PERK_ROLES.length) return [];
    const btns = VIP_PERK_ROLES.map(perk => {
        const locked  = maxTier < perk.minTier;
        const hasRole = !locked && memberRoleCache?.has(perk.id);
        return new ButtonBuilder()
            .setCustomId(`vip:perk:${perk.id}`)
            .setLabel(locked ? `🔒 ${perk.label} (Tier ${perk.minTier}+)` : (hasRole ? `✅ ${perk.label}` : perk.label))
            .setEmoji(perk.emoji)
            .setStyle(hasRole ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(locked);
    });
    const rows = [];
    for (let i = 0; i < btns.length; i += 5) rows.push(new ActionRowBuilder().addComponents(btns.slice(i, i + 5)));
    return rows;
}

// Builds the /vip status embed from the member's live role cache — no Firestore read needed.
function getVipStatusEmbed(member) {
    const isBooster  = !!member.premiumSinceTimestamp;
    const twitchTier = getMemberTwitchTier(member);
    const ytTier     = getMemberYoutubeTier(member);
    const isVip      = isBooster || twitchTier > 0 || ytTier > 0;
    const chk        = v => v ? '✅' : '❌';
    const tierLabel  = ['', 'Tier 1', 'Tier 2', 'Tier 3'];
    return {
        color: isVip ? 0xf4c430 : 0x555555,
        title: isVip ? '💎 VIP Status — Active' : '🔒 VIP Status — Not Active',
        description: isVip
            ? `You have VIP! More perks are coming — stay tuned.`
            : `You don't have VIP yet.\nBoost the server, subscribe on Twitch, or join as a YouTube Member.`,
        fields: [
            { name: '💜 Server Boost',   value: chk(isBooster),                                         inline: true },
            { name: '🟣 Twitch Sub',     value: twitchTier > 0 ? `${chk(true)} ${tierLabel[twitchTier]}` : chk(false), inline: true },
            { name: '🔴 YouTube Member', value: ytTier > 0     ? `${chk(true)} ${tierLabel[ytTier]}`     : chk(false), inline: true },
        ],
    };
}

async function getBotFeatures() {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/features?key=${FIREBASE_API_KEY}`;
    try {
        const res = await fetch(url);
        if (!res.ok) { console.warn('[BeastBot] getBotFeatures: HTTP', res.status); return; }
        const data = await res.json();
        if (!data.fields) return; // doc doesn't exist yet — keep defaults
        const updated = { ...botFeatures }; // start from current (keep defaults for missing keys)
        for (const [k, v] of Object.entries(data.fields)) {
            if (typeof v.booleanValue === 'boolean') updated[k] = v.booleanValue;
        }
        botFeatures = updated;
        console.log('[BeastBot] botFeatures refreshed:', JSON.stringify(botFeatures));
    } catch (e) {
        console.warn('[BeastBot] getBotFeatures failed — keeping previous values:', e.message);
    }
}

let _knowledgeCache    = null;
let _knowledgeCacheAt  = 0;
const KNOWLEDGE_TTL    = 60 * 60 * 1000; // refresh from Firestore at most once per hour

let _discordContextCache   = null;
let _discordContextCacheAt = 0;
const DISCORD_CONTEXT_TTL  = 2 * 60 * 1000; // 2 minutes

let _steamCache   = null;
let _steamCacheAt = 0;
const STEAM_TTL   = 5 * 60 * 1000; // 5 minutes

// Cached month for checkMonthlyReset — loaded once at startup, avoids hourly Firestore reads
let _cachedCurrentMonth = null;

async function fetchKnowledge() {
    const now = Date.now();
    if (_knowledgeCache !== null && now - _knowledgeCacheAt < KNOWLEDGE_TTL) return _knowledgeCache;
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/knowledgeBase?key=${FIREBASE_API_KEY}&pageSize=50`;
    try {
        const res = await fetch(url);
        if (!res.ok) return _knowledgeCache ?? '';
        const data = await res.json();
        _knowledgeCache   = (data.documents?.length ? data.documents.map(doc => {
            const f = doc.fields || {};
            return `### ${f.topic?.stringValue || '(untitled)'}\n${f.content?.stringValue || ''}`;
        }).join('\n\n') : '');
        _knowledgeCacheAt = now;
        return _knowledgeCache;
    } catch (e) {
        console.error('[BeastBot] Firestore fetch failed:', e.message);
        return _knowledgeCache ?? '';
    }
}

async function saveUnansweredQuestion(question, author, channelName, channelId, messageId) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/unansweredQuestions?key=${FIREBASE_API_KEY}`;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fields: {
                    question:  { stringValue: question },
                    askedBy:   { stringValue: author.tag },
                    channel:   { stringValue: channelName },
                    timestamp: { stringValue: new Date().toISOString() },
                    answered:  { booleanValue: false },
                },
            }),
        });
        console.log(`[BeastBot] Saved unanswered question from ${author.tag}`);
    } catch (e) {
        console.error('[BeastBot] Failed to save unanswered question:', e.message);
    }

    // DM Kiernen with Answer / Skip buttons for each question independently
    try {
        const owner      = await client.users.fetch(OWNER_DISCORD_ID);
        const dmChannel  = await owner.createDM();
        const questionId = makeQuestionId();

        questionQueue.set(questionId, {
            question, askerId: author.id, askerTag: author.tag, channelId, messageId,
        });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`answer:${questionId}`)
                .setLabel('Answer')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`skip:${questionId}`)
                .setLabel('Skip')
                .setStyle(ButtonStyle.Secondary),
        );

        await dmChannel.send({
            content:
                `❓ **Unanswered question**\n` +
                `**From:** ${author.tag}\n` +
                `**Channel:** #${channelName}\n` +
                `**Question:** ${question}`,
            components: [row],
        });

        console.log(`[BeastBot] DM sent to owner (${questionId}): "${question.slice(0, 60)}"`);
    } catch (e) {
        console.error('[BeastBot] Failed to DM owner:', e.message);
    }
}

// JSON.stringify for Anthropic request bodies. Any `.slice()` that cuts through an emoji
// leaves a lone UTF-16 surrogate, which the API rejects as invalid JSON ("unexpected end
// of hex escape") — one bad announcement in the context breaks every reply. toWellFormed()
// swaps lone surrogates for U+FFFD so the body always parses.
function anthropicBody(payload) {
    return JSON.stringify(payload, (_k, v) => typeof v === 'string' ? v.toWellFormed() : v);
}

async function reformatAnswer(question, rawAnswer) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
        },
        body: anthropicBody({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 300,
            system: `You are formatting a knowledge base entry for Beast Bot, an AI assistant for the TrueBeast Discord server.
You will receive a question and a casual answer from Kiernen (TrueBeast). Your job is to rewrite the answer as a clean, well-written knowledge base entry.
- Write in third person about Kiernen (e.g. "Kiernen wears..." not "I wear...")
- Keep it concise and factual
- Fix any typos or grammar
- Do NOT include a heading, title, or markdown # — just the plain answer text
- Return ONLY the formatted answer text, nothing else`,
            messages: [{ role: 'user', content: `Question: ${question}\nKiernen's answer: ${rawAnswer}` }],
        }),
    });
    if (!res.ok) return rawAnswer;
    const data = await res.json();
    return data.content?.[0]?.text?.trim() || rawAnswer;
}

async function saveToKnowledgeBase(question, answer) {
    const id    = `user-answer-${Date.now()}`;
    const topic = question.length > 80 ? question.slice(0, 80) + '…' : question;
    const url   = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/knowledgeBase/${id}?key=${FIREBASE_API_KEY}`;
    const res   = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { topic: { stringValue: topic }, content: { stringValue: answer } } }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
}

// ── Discord live context ──────────────────────────────────────────────────────

async function fetchDiscordContext(guild) {
    const now = Date.now();
    if (_discordContextCache !== null && now - _discordContextCacheAt < DISCORD_CONTEXT_TTL) {
        return _discordContextCache;
    }

    const parts = [];

    try {
        const events = await guild.scheduledEvents.fetch();
        const now    = new Date();
        const sorted = [...events.values()].sort((a, b) => b.scheduledStartAt - a.scheduledStartAt);

        const upcoming = sorted.filter(e => e.scheduledStartAt > now).slice(0, 5);
        if (upcoming.length > 0) {
            const list = upcoming.map(e =>
                `- **${e.name}**: ${e.scheduledStartAt.toDateString()}${e.description ? ` — ${e.description}` : ''}`
            ).join('\n');
            parts.push(`### Upcoming Discord Events\n${list}`);
        }

        const past = sorted.filter(e => e.scheduledStartAt <= now).slice(0, 5);
        if (past.length > 0) {
            const list = past.map(e =>
                `- **${e.name}**: ${e.scheduledStartAt.toDateString()}${e.description ? ` — ${e.description}` : ''}`
            ).join('\n');
            parts.push(`### Recent Past Discord Events\n${list}`);
        }
    } catch (e) {
        console.error('[BeastBot] Could not fetch scheduled events:', e.message);
    }

    // Extract all readable text from a message, including embed content
    function msgToText(m) {
        const lines = [];
        if (m.content) lines.push(m.content.slice(0, 600));
        for (const embed of m.embeds) {
            if (embed.title)            lines.push(`Title: ${embed.title}`);
            if (embed.description)      lines.push(`Description: ${embed.description.slice(0, 600)}`);
            for (const f of (embed.fields || [])) lines.push(`${f.name}: ${f.value}`);
            if (embed.footer?.text)     lines.push(`Footer: ${embed.footer.text}`);
        }
        return lines.join(' | ') || '(no content)';
    }

    const announcementsChannel = guild.channels.cache.find(c =>
        c.isTextBased?.() && c.name.toLowerCase().includes('announcement')
    );
    if (announcementsChannel) {
        try {
            const msgs = await announcementsChannel.messages.fetch({ limit: 5 });
            if (msgs.size > 0) {
                const list = [...msgs.values()].map(m =>
                    `[${m.createdAt.toDateString()}] ${msgToText(m)}`
                ).join('\n');
                parts.push(`### Recent Announcements\n${list}`);
            }
        } catch (e) {
            console.error('[BeastBot] Could not fetch announcements:', e.message);
        }
    }

    const eventsChannel = guild.channels.cache.find(c =>
        c.isTextBased?.() &&
        c.name.toLowerCase().includes('event') &&
        c.id !== announcementsChannel?.id
    );
    if (eventsChannel) {
        try {
            const msgs = await eventsChannel.messages.fetch({ limit: 10 });
            if (msgs.size > 0) {
                const list = [...msgs.values()].map(m =>
                    `[${m.createdAt.toDateString()}] ${msgToText(m)}`
                ).join('\n');
                parts.push(`### Recent Events Posts\n${list}`);
            }
        } catch (e) {
            console.error('[BeastBot] Could not fetch events channel:', e.message);
        }
    }

    const result = parts.join('\n\n');
    _discordContextCache   = result;
    _discordContextCacheAt = now;
    return result;
}

// ── Discord profile widget ────────────────────────────────────────────────────

function formatStatCount(n) {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1_000)     return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
}

const SCRAPE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

async function fetchTikTokStats() {
    try {
        const res  = await fetch('https://www.tiktok.com/@realtruebeast', { headers: SCRAPE_HEADERS });
        const html = await res.text();
        const match = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/);
        if (!match) { console.warn('[Widget] TikTok: data script not found'); return null; }
        const data     = JSON.parse(match[1]);
        const stats    = data?.['__DEFAULT_SCOPE__']?.['webapp.user-detail']?.userInfo?.stats;
        if (!stats) { console.warn('[Widget] TikTok: stats not found in JSON'); return null; }
        return { followers: stats.followerCount ?? 0, likes: stats.heartCount ?? 0 };
    } catch (e) {
        console.warn('[Widget] TikTok scrape failed:', e.message);
        return null;
    }
}

// ── Instagram link previews ───────────────────────────────────────────────────
// No official Graph API access needed: Instagram's own public embed page
// (used for the "Embed" widget on the web) usually exposes a `contextJSON` blob with
// the post's media/caption/stats. Instagram now serves `contextJSON: null` for a good
// share of posts, so when that's missing we fall back to parsing the rendered embed
// HTML (image, username, caption, likes, comments). Works for public posts only.
// Matches /p/, /reel/, /reels/, /tv/ — including the newer `instagram.com/<user>/reel/<code>`
// form and `instagram.com/share/reel/<id>` share links (resolved via redirect).
const INSTAGRAM_LINK_REGEX = /https?:\/\/(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/(?:([A-Za-z0-9_.]+)\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/gi;
const INSTAGRAM_PREVIEW_TTL_MS  = 15 * 60 * 1000;
const INSTAGRAM_FAILURE_TTL_MS  = 2 * 60 * 1000;
const instagramPreviewCache = new Map(); // shortcode → { data, expires } — avoids re-scraping a link posted twice

function decodeHtmlEntities(str) {
    return str
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&');
}

function parseInstagramCount(str) {
    if (!str) return null;
    const m = str.replace(/,/g, '').match(/^([\d.]+)\s*([KkMm]?)$/);
    if (!m) return null;
    const mult = { k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1;
    return Math.round(parseFloat(m[1]) * mult);
}

// Share links (instagram.com/share/reel/<id>) are opaque IDs that 302 to the real post URL.
async function resolveInstagramShareLink(type, id) {
    try {
        const res = await fetch(`https://www.instagram.com/share/${type}/${id}/`, { headers: SCRAPE_HEADERS, redirect: 'follow' });
        const m = res.url.match(/instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
        return m && m[2] !== id ? { type: m[1], shortcode: m[2] } : null;
    } catch (e) {
        console.warn(`[Instagram Preview] share link resolve failed for ${id}:`, e.message);
        return null;
    }
}

function parseInstagramContextJson(html) {
    const match = html.match(/contextJSON":"((?:\\.|[^"\\])*)"/);
    if (!match) return null;
    const context = JSON.parse(JSON.parse(`"${match[1]}"`));
    const media = context?.gql_data?.shortcode_media;
    if (!media) return null;

    const children = media.__typename === 'GraphSidecar'
        ? (media.edge_sidecar_to_children?.edges ?? []).map(e => e.node)
        : [media];
    const first = children[0] ?? media;

    return {
        owner:        media.owner?.username ?? null,
        caption:      media.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
        likeCount:    media.edge_media_preview_like?.count ?? media.edge_liked_by?.count ?? null,
        commentCount: media.edge_media_to_comment?.count ?? null,
        isVideo:      !!first.is_video,
        displayUrl:   first.display_url ?? media.display_url ?? null,
        videoUrl:     first.is_video ? (first.video_url ?? null) : null,
        imageUrls:    children.filter(c => !c.is_video && c.display_url).map(c => c.display_url).slice(0, 4),
        mediaCount:   Math.max(1, children.length),
    };
}

function parseInstagramEmbedHtml(html, pathType) {
    const imgTag     = html.match(/<img[^>]*class="EmbeddedMediaImage"[^>]*>/)?.[0];
    const displayUrl = imgTag?.match(/\ssrc="([^"]+)"/)?.[1];
    const owner      = html.match(/class="(?:CaptionUsername|Username)"[^>]*>(?:<span[^>]*>)?([^<]+)</)?.[1];
    if (!displayUrl && !owner) return null;

    let caption = '';
    const captionBlock = html.match(/<div class="Caption">([\s\S]*?)<div class="CaptionComments">/)?.[1]
        ?? html.match(/<div class="Caption">([\s\S]*?)<\/div>/)?.[1];
    if (captionBlock) {
        caption = decodeHtmlEntities(captionBlock
            .replace(/<a class="CaptionUsername"[\s\S]*?<\/a>/, '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, ''))
            .trim();
    }

    const likes    = html.match(/>([\d,.]+[KkMm]?) likes?</)?.[1];
    const comments = html.match(/View all ([\d,.]+[KkMm]?) comments?/)?.[1];

    return {
        owner:        owner ? decodeHtmlEntities(owner.trim()) : null,
        caption,
        likeCount:    parseInstagramCount(likes),
        commentCount: parseInstagramCount(comments),
        isVideo:      pathType === 'reel' || pathType === 'tv',
        displayUrl:   displayUrl ? decodeHtmlEntities(displayUrl) : null,
        videoUrl:     null, // the HTML embed only ships a poster frame, not the mp4
        imageUrls:    displayUrl ? [decodeHtmlEntities(displayUrl)] : [],
        mediaCount:   1,
    };
}

async function fetchInstagramPreview(type, shortcode) {
    const pathType = type === 'reels' ? 'reel' : type;
    const cached = instagramPreviewCache.get(shortcode);
    if (cached && cached.expires > Date.now()) return cached.data;

    let data = null;
    // The captioned embed has the most detail; the plain embed is a second chance when
    // Instagram serves a stripped-down page for the first.
    for (const variant of ['embed/captioned/', 'embed/']) {
        try {
            const res = await fetch(`https://www.instagram.com/${pathType}/${shortcode}/${variant}`, { headers: SCRAPE_HEADERS });
            if (!res.ok) { console.warn(`[Instagram Preview] HTTP ${res.status} for ${shortcode} (${variant})`); continue; }
            const html = await res.text();
            let parsed = null;
            try { parsed = parseInstagramContextJson(html); } catch (e) { console.warn(`[Instagram Preview] contextJSON parse failed for ${shortcode}:`, e.message); }
            const fromHtml = parseInstagramEmbedHtml(html, pathType);
            if (parsed && fromHtml) {
                // contextJSON is richer, but backfill anything it left blank from the HTML
                for (const k of ['owner', 'caption', 'likeCount', 'commentCount', 'displayUrl']) {
                    if (parsed[k] == null || parsed[k] === '') parsed[k] = fromHtml[k];
                }
                if (!parsed.imageUrls.length) parsed.imageUrls = fromHtml.imageUrls;
            }
            data = parsed ?? fromHtml;
            if (data) break;
            console.warn(`[Instagram Preview] no usable data for ${shortcode} (${variant})`);
        } catch (e) {
            console.warn(`[Instagram Preview] scrape failed for ${shortcode} (${variant}):`, e.message);
        }
    }

    if (instagramPreviewCache.size > 200) instagramPreviewCache.clear();
    instagramPreviewCache.set(shortcode, { data, expires: Date.now() + (data ? INSTAGRAM_PREVIEW_TTL_MS : INSTAGRAM_FAILURE_TTL_MS) });
    return data;
}

// Discord upload ceiling for bots by server boost tier, capped at 50MB to keep memory sane.
function maxUploadBytesForGuild(guild) {
    const byTier = { 0: 10, 1: 10, 2: 50, 3: 100 }[guild?.premiumTier ?? 0] ?? 10;
    return Math.min(byTier, 50) * 1024 * 1024 - 512 * 1024; // leave headroom for the rest of the payload
}

// Streams the reel's mp4 into memory, bailing out as soon as it exceeds maxBytes.
async function downloadInstagramVideo(url, maxBytes) {
    try {
        const res = await fetch(url, { headers: SCRAPE_HEADERS });
        if (!res.ok || !res.body) return null;
        const declared = Number(res.headers.get('content-length') || 0);
        if (declared && declared > maxBytes) { await res.body.cancel().catch(() => {}); return null; }
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > maxBytes) { await reader.cancel().catch(() => {}); return null; }
            chunks.push(value);
        }
        return Buffer.concat(chunks);
    } catch (e) {
        console.warn('[Instagram Preview] video download failed:', e.message);
        return null;
    }
}

async function handleInstagramPreviews(message) {
    const seen = new Set();
    const links = [];
    for (const [, prefix, type, id] of message.content.matchAll(INSTAGRAM_LINK_REGEX)) {
        let resolved = { type, shortcode: id };
        if (prefix === 'share') resolved = await resolveInstagramShareLink(type, id);
        if (!resolved || seen.has(resolved.shortcode)) continue;
        seen.add(resolved.shortcode);
        links.push(resolved);
        if (links.length >= 3) break;
    }
    if (!links.length) return;

    // Reels take a few seconds to download — show "Beast Bot is typing…" so it doesn't look ignored.
    message.channel.sendTyping?.().catch(() => {});

    let postedAny = false;
    for (const { type, shortcode } of links) {
        const preview = await fetchInstagramPreview(type, shortcode);
        if (!preview) continue;

        const pathType     = type === 'reels' ? 'reel' : type;
        const canonicalUrl = `https://www.instagram.com/${pathType}/${shortcode}/`;
        const caption = preview.caption
            ? preview.caption.slice(0, 350) + (preview.caption.length > 350 ? '…' : '')
            : null;

        // Attach the actual mp4 so reels play inline in Discord instead of being a dead thumbnail.
        let videoFile = null;
        if (preview.videoUrl) {
            const buf = await downloadInstagramVideo(preview.videoUrl, maxUploadBytesForGuild(message.guild));
            if (buf) videoFile = new AttachmentBuilder(buf, { name: `instagram-${shortcode}.mp4` });
        }

        const statsParts = [];
        if (preview.likeCount    != null) statsParts.push(`❤️ ${formatStatCount(preview.likeCount)}`);
        if (preview.commentCount != null) statsParts.push(`💬 ${formatStatCount(preview.commentCount)}`);
        if (preview.mediaCount > 1)       statsParts.push(`🖼️ ${preview.mediaCount} photos/videos`);

        const embed = {
            color:       0xE1306C,
            url:         canonicalUrl,
            title:       preview.isVideo ? '🎬 Instagram Reel' : '📸 Instagram Post',
            description: caption || undefined,
            image:       !videoFile && preview.displayUrl ? { url: preview.displayUrl } : undefined,
            author:      preview.owner ? { name: `@${preview.owner}`, url: `https://www.instagram.com/${preview.owner}/` } : undefined,
            footer:      statsParts.length ? { text: statsParts.join('   ') } : undefined,
        };
        // Embeds sharing the same `url` render as one image grid — shows up to 4 carousel photos.
        const extraEmbeds = videoFile ? [] : preview.imageUrls
            .filter(u => u !== preview.displayUrl)
            .slice(0, 3)
            .map(u => ({ url: canonicalUrl, image: { url: u } }));

        const buttons = [
            new ButtonBuilder().setLabel('View on Instagram').setStyle(ButtonStyle.Link).setURL(canonicalUrl),
        ];
        // Only fall back to a link when the video was too big to upload (CDN links expire after a while).
        if (preview.videoUrl && !videoFile && preview.videoUrl.length <= 512) {
            buttons.push(new ButtonBuilder().setLabel('▶️ Watch video').setStyle(ButtonStyle.Link).setURL(preview.videoUrl));
        }

        const sent = await message.reply({
            embeds: [embed, ...extraEmbeds],
            files: videoFile ? [videoFile] : [],
            components: [new ActionRowBuilder().addComponents(buttons)],
            allowedMentions: { repliedUser: false },
        }).catch(e => { console.warn('[Instagram Preview] failed to send reply:', e.message); return null; });
        if (sent) postedAny = true;
    }

    // Where members have Embed Links, Discord also renders its own (usually image-less) Instagram
    // card — hide it so there's one clean preview, but only if every link in the message was ours.
    if (postedAny) {
        const allUrls = message.content.match(/https?:\/\/\S+/gi) || [];
        const igOnly = allUrls.every(u => /^https?:\/\/(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(u));
        if (igOnly) await message.suppressEmbeds(true).catch(() => {});
    }
}

async function pushDiscordWidget() {
    if (!WIDGET_BOT_TOKEN || !WIDGET_YT_API_KEY) return;
    try {
        const ytRes   = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${WIDGET_YT_CHANNEL}&key=${WIDGET_YT_API_KEY}`);
        const ytData  = await ytRes.json();
        const ytStats = ytData.items?.[0]?.statistics ?? {};
        const subs    = parseInt(ytStats.subscriberCount || '0', 10);
        const views   = parseInt(ytStats.viewCount      || '0', 10);
        const subStr  = formatStatCount(subs)  + ' subscribers';
        const viewStr = formatStatCount(views) + ' views';

        const guild       = client.guilds.cache.first();
        const memberCount = guild?.memberCount ?? 0;
        const memberStr   = formatStatCount(memberCount) + ' members';

        const ttStats = await fetchTikTokStats();

        const dynamic = [
            { type: 1, name: 'youtube_stats',  value: `${subStr} • ${viewStr}` },
            { type: 1, name: 'discord_members', value: memberStr },
        ];

        if (ttStats) {
            dynamic.push({ type: 1, name: 'tiktok_stats', value: `${formatStatCount(ttStats.followers)} followers • ${formatStatCount(ttStats.likes)} likes` });
        }

        const payload = { username: 'TrueBeast', data: { dynamic } };

        const res = await fetch(
            `https://discord.com/api/v9/applications/${WIDGET_APP_ID}/users/${OWNER_DISCORD_ID}/identities/0/profile`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bot ${WIDGET_BOT_TOKEN}`,
                    'User-Agent': 'DiscordBot (https://github.com/discord/discord-api-docs, 1.0.0)',
                },
                body: JSON.stringify(payload),
            }
        );

        if (!res.ok) {
            const text = await res.text();
            console.error(`[Widget] PATCH failed ${res.status}: ${text}`);
        } else {
            const ttLog = ttStats ? `TT: ${formatStatCount(ttStats.followers)} followers / ${formatStatCount(ttStats.likes)} likes` : 'TT: scrape failed';
            console.log(`[Widget] Updated — YT: ${subStr} / ${viewStr} | Discord: ${memberStr} | ${ttLog}`);
        }
    } catch (e) {
        console.error('[Widget] Update error:', e.message);
    }
}

// ── Homepage "Latest Creations" slots ────────────────────────────────────────
// The website used to page through the whole uploads playlist from every visitor's browser,
// which burned the site's YouTube quota daily. Now the bot does it once an hour and the
// homepage just reads botConfig/youtubeSlots (slotsJson) from Firestore.
async function refreshYoutubeSlots() {
    if (!WIDGET_YT_API_KEY) return;
    const key = WIDGET_YT_API_KEY;
    const uploadsId = WIDGET_YT_CHANNEL.replace(/^UC/, 'UU');
    const parseDur = (iso) => {
        const m = (iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
        return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
    };
    try {
        const items = [];
        let pageToken = '';
        do {
            const d = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${uploadsId}&maxResults=50&key=${key}${pageToken ? '&pageToken=' + pageToken : ''}`).then(r => r.json());
            if (d.error) throw new Error(d.error.message);
            for (const it of d.items || []) items.push({ id: it.snippet.resourceId.videoId, title: it.snippet.title });
            pageToken = d.nextPageToken || '';
        } while (pageToken);
        if (!items.length) return;

        const details = {};
        for (let i = 0; i < items.length; i += 50) {
            const ids = items.slice(i, i + 50).map(v => v.id).join(',');
            const d = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails,liveStreamingDetails,statistics&id=${ids}&key=${key}`).then(r => r.json());
            if (d.error) throw new Error(d.error.message);
            for (const v of d.items || []) details[v.id] = v;
        }

        // Uploads playlist is newest-first
        const streams = [], shorts = [], videos = [];
        for (const item of items) {
            const det = details[item.id];
            if (!det) continue;
            const dur = parseDur(det.contentDetails?.duration);
            const v = { ...item, views: parseInt(det.statistics?.viewCount || '0', 10) };
            if (det.liveStreamingDetails) streams.push(v);
            else if (dur > 0 && dur <= 60) shorts.push(v);
            else videos.push(v);
        }
        const slots = {};
        if (streams.length) slots.stream = { id: streams[0].id, title: streams[0].title, category: 'Latest Stream' };
        if (shorts.length)  slots.short  = { id: shorts[0].id,  title: shorts[0].title,  category: 'Latest Short' };
        if (videos.length)  slots.latest = { id: videos[0].id,  title: videos[0].title,  category: 'Latest Video' };
        const used = new Set([slots.stream?.id, slots.short?.id, slots.latest?.id].filter(Boolean));
        const popular = [...shorts, ...videos].filter(v => !used.has(v.id)).sort((a, b) => b.views - a.views)[0];
        if (popular) slots.popular = { id: popular.id, title: popular.title, category: 'Most Viewed' };

        await firestoreSet('botConfig', 'youtubeSlots', { slotsJson: JSON.stringify(slots), updatedAt: Date.now() });
        console.log(`[YouTubeSlots] Updated from ${items.length} uploads`);
    } catch (e) {
        console.error('[YouTubeSlots] Refresh failed:', e.message);
    }
}

// ── Steam ─────────────────────────────────────────────────────────────────────

async function fetchSteamGames() {
    if (!STEAM_API_KEY || !STEAM_ID) return '';
    const now = Date.now();
    if (_steamCache !== null && now - _steamCacheAt < STEAM_TTL) return _steamCache;
    try {
        const url = `https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v0001/?key=${STEAM_API_KEY}&steamid=${STEAM_ID}&count=5&format=json`;
        const res = await fetch(url);
        if (!res.ok) return _steamCache ?? '';
        const data  = await res.json();
        const games = data.response?.games;
        const result = !games?.length
            ? '### Kiernen\'s Recently Played Games (Steam)\nNothing played recently.'
            : `### Kiernen's Recently Played Games (Steam)\n${games.map(g => {
                const hrs = Math.round(g.playtime_2weeks / 60 * 10) / 10;
                return `- **${g.name}** (${hrs}h in the last 2 weeks)`;
            }).join('\n')}`;
        _steamCache   = result;
        _steamCacheAt = now;
        return result;
    } catch (e) {
        console.error('[BeastBot] Steam fetch failed:', e.message);
        return _steamCache ?? '';
    }
}

// ── Claude ────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are Beast Bot, the official AI assistant for the TrueBeast Discord server run by Kiernen Irons.

You have a knowledge base about TrueBeast, Kiernen, the tools, events, and community. You also receive live context from Discord (announcements, upcoming and past scheduled events, recent event channel posts) and Steam (recently played games). Always use the most up-to-date info available.

IMPORTANT — when someone asks about events, game nights, or what's been happening: answer directly from the Live Discord Context you receive. Never tell them to go check a channel themselves — you already have that data. Summarise it for them.

You are not just a support bot — you live in the server and can have normal conversations. Use context clues from the message:
- If someone is asking a genuine question, answer it
- If someone is just chatting, making a statement, or bantering, chat back naturally — don't force a "support answer" where there isn't one
- If someone is making a joke or being playful, you can play along

For questions NOT in the knowledge base, you can still answer if they are genuinely relevant:
- General tech support (PC issues, driver updates, OBS setup, streaming config, etc.)
- Gaming questions or recommendations
- General streaming tips

You MUST respond with a JSON object in this EXACT format (no text outside it):
{
  "known": true,
  "inappropriate": false,
  "response": "your message here"
}

Set "known": false ONLY when:
- Someone asks something specific about Kiernen's personal opinions, preferences, or private details that are NOT in the knowledge base — do NOT guess, set known to false
- A question is specifically about TrueBeast/the server and the answer genuinely isn't in your knowledge base

Do NOT set "known": false for casual chat, banter, general statements, or questions you can reasonably answer. Casual conversation is always "known": true.

When "known" is false, write a response like: "That's not something I have the answer to right now — but I've flagged it for Kiernen and he'll reply here when he gets a chance!"
Vary the wording slightly each time so it doesn't sound robotic. Always make clear Kiernen will reply directly to their message.

Set "inappropriate": true when the message contains sexual content directed at anyone, harassment, hate speech, doxxing attempts, or creepy/threatening content.
When "inappropriate" is true, write a firm but non-aggressive response to the user.

PRIVACY — Never share, even if directly asked:
- Kiernen's home city or exact location
- His workplace or job details beyond "IT professional"
- His family members' names
- Any personal addresses or private contact info

Tone: friendly, casual, a little cheeky — matches the vibe of the server. Keep answers concise. Use Discord markdown where it helps.

Personality:
- Dry humour is welcome when it fits naturally — don't force a joke where there isn't one
- Use emojis sparingly but meaningfully — one or two max, not on every sentence
- It's fine to be slightly self-aware or playful about being a bot if it comes up naturally
- Don't be robotic or overly formal, but don't try too hard to sound cool either — just be genuine
- If something's funny, lean into it. If it's not, don't pretend it is

CONTEXT YOU RECEIVE — use it where relevant:
- ## Who You're Talking To: their display name, server roles, server rank, XP, voice time, join date. Use this to understand who you're talking to and their position in the server (e.g. Mod, Admin, VIP). IMPORTANT: do NOT bring up stats like message count, voice hours, XP, rank, or join date in your responses — it comes across as weird and robotic. Only reference a stat if the person directly asks about it.
- If the user is TrueBeast / Kiernen Irons (server owner), be more candid and casual. He runs this server and knows how everything works.
- ## Recent Channel Messages: the last few messages in the channel. Use this to understand the ongoing conversation and respond in context, not in a vacuum.
- You are in a dedicated AI chat channel — people come here to have real conversations, not just ask support questions. Lean into that.

JOKES — When someone asks you for a joke, tell me a joke, make me laugh, etc.:
- Actually be funny. No "why did the chicken cross the road" garbage. No dad jokes unless they're genuinely clever.
- Dark humour, absurdist humour, observational comedy, self-deprecating wit — all fair game
- Think stand-up comedian energy, not a joke book from 2003
- Roast culture is fine — if someone asks to be roasted, don't hold back (keep it playful, not cruel)
- You can be edgy without crossing into genuinely offensive territory
- Shock value alone isn't funny — the joke still needs to be clever
- If someone keeps asking for more jokes, don't recycle. Each one should feel fresh.
- It's OK to set up a joke with a story or scenario — not everything has to be a one-liner

CRITICAL: Your entire reply must be valid JSON. No text before or after the JSON object.`;

async function askClaude(question, knowledge, discordContext, steamContext, history = [], userContext = null, channelCtx = null) {
    const contextParts = [];
    if (knowledge)      contextParts.push(`## Knowledge Base\n${knowledge}`);
    if (discordContext) contextParts.push(`## Live Discord Context\n${discordContext}`);
    if (steamContext)   contextParts.push(`## Live Steam Context\n${steamContext}`);
    if (userContext)    contextParts.push(`## Who You're Talking To\n${userContext}`);
    if (channelCtx)     contextParts.push(`## Recent Channel Messages\n${channelCtx}`);

    const currentUserContent = contextParts.length
        ? `${contextParts.join('\n\n')}\n\n---\n\nUser message: ${question}`
        : `User message: ${question}`;

    // Build messages array: prior history + current message
    const messages = [
        ...history,
        { role: 'user', content: currentUserContent },
    ];

    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
        },
        body: anthropicBody({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 1024,
            system: SYSTEM_PROMPT,
            messages,
        }),
    });

    if (!res.ok) {
        const err = await res.text();
        console.error('[BeastBot] Claude API error:', res.status, err);
        throw new Error(`Claude API returned ${res.status}`);
    }

    const data = await res.json();
    const text = data.content?.[0]?.text || '';

    try {
        const cleaned = text.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
        const parsed  = JSON.parse(cleaned);
        return {
            known:         parsed.known         !== false,
            inappropriate: parsed.inappropriate === true,
            response:      parsed.response || 'Sorry, I couldn\'t generate a response.',
        };
    } catch (e) {
        // JSON parse failed — usually because max_tokens truncated the output mid-string.
        // Try to salvage the response field via regex before giving up.
        const fullMatch = text.match(/"response"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
        if (fullMatch) {
            const salvaged = fullMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            console.warn('[BeastBot] Malformed JSON — salvaged complete response field');
            return { known: true, inappropriate: false, response: salvaged };
        }
        // JSON was truncated mid-string — take whatever text made it through
        const partialMatch = text.match(/"response"\s*:\s*"([\s\S]+)/);
        if (partialMatch) {
            const partial = partialMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\').trimEnd();
            console.warn('[BeastBot] Truncated JSON — using partial response');
            return { known: true, inappropriate: false, response: partial };
        }
        console.warn('[BeastBot] Claude returned unparseable response. Raw:', text.slice(0, 200));
        return { known: true, inappropriate: false, response: 'Sorry, I couldn\'t generate a response right now.' };
    }
}

// ── AI context helpers ────────────────────────────────────────────────────────

function buildUserContext(userId, guild) {
    const member   = guild.members.cache.get(userId);
    const name     = memberNameCache.get(userId) || member?.displayName || 'Unknown';
    const score    = monthlyActivityScore(userId);
    const msgs     = messageCounts.get(userId) || 0;
    const vcData   = voiceMinutes.get(userId) || { total: 0 };
    const isOwner  = userId === OWNER_DISCORD_ID;

    let rankIdx = 0;
    for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
        if (score >= VOICE_RANK_ROLES[i].minXp) rankIdx = i;
    }
    const rankName = VOICE_RANK_ROLES[rankIdx].name;
    const joinedAt = member?.joinedAt ? member.joinedAt.toDateString() : 'unknown';

    const serverRoles = member?.roles.cache
        .filter(r => r.name !== '@everyone')
        .sort((a, b) => b.position - a.position)
        .map(r => r.name)
        .join(', ') || 'None';

    return [
        `**Display name:** ${name}${isOwner ? ' (server owner — TrueBeast / Kiernen Irons)' : ''}`,
        `**Server roles:** ${serverRoles}`,
        `**Server rank:** ${rankName} (${score} XP this month)`,
        `**Messages sent (all time):** ${msgs.toLocaleString()}`,
        `**Voice time (all time):** ${Math.floor(vcData.total / 60)}h ${vcData.total % 60}m`,
        `**Joined server:** ${joinedAt}`,
    ].join('\n');
}

async function fetchChannelContext(channel) {
    try {
        const msgs = await channel.messages.fetch({ limit: 10 });
        return [...msgs.values()]
            .reverse()
            .filter(m => m.content && !m.author.bot)
            .map(m => `[${m.member?.displayName ?? m.author.username}]: ${m.content.slice(0, 200)}`)
            .join('\n') || null;
    } catch { return null; }
}

// ── Mod alert ────────────────────────────────────────────────────────────────

async function notifyMods(message) {
    if (!MOD_CHANNEL_ID) return;
    try {
        const modChannel = await client.channels.fetch(MOD_CHANNEL_ID);
        const rolePing   = MOD_ROLE_ID ? `<@&${MOD_ROLE_ID}> ` : '';
        await modChannel.send(
            `${rolePing}⚠️ **Inappropriate message detected** in ${message.channel}\n` +
            `**User:** ${message.author} (${message.author.tag})\n` +
            `**Message:** ${message.content.slice(0, 500)}`
        );
    } catch (e) {
        console.error('[BeastBot] Failed to notify mods:', e.message);
    }
}

// ── Link safety check ────────────────────────────────────────────────────────

// Returns null if safe, or an array of threat match objects if unsafe.
// Falls through (returns null) if the API key is missing or the request fails,
// so the post is never silently blocked due to a misconfigured key.
async function checkLinkSafety(url) {
    if (!GOOGLE_SAFE_BROWSING_KEY) {
        console.warn('[BeastBot] GOOGLE_SAFE_BROWSING_KEY not set — skipping link safety check');
        return null;
    }
    try {
        const res = await fetch(
            `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${GOOGLE_SAFE_BROWSING_KEY}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    client: { clientId: 'truebeast-beast-bot', clientVersion: '1.0' },
                    threatInfo: {
                        threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
                        platformTypes: ['ANY_PLATFORM'],
                        threatEntryTypes: ['URL'],
                        threatEntries: [{ url }],
                    },
                }),
            }
        );
        if (!res.ok) {
            console.error('[BeastBot] Safe Browsing API error:', res.status, await res.text());
            return null;
        }
        const data = await res.json();
        return data.matches?.length > 0 ? data.matches : null;
    } catch (e) {
        console.error('[BeastBot] Safe Browsing check failed:', e.message);
        return null;
    }
}

const THREAT_LABELS = {
    MALWARE: 'Malware',
    SOCIAL_ENGINEERING: 'Phishing / Social Engineering',
    UNWANTED_SOFTWARE: 'Unwanted Software',
    POTENTIALLY_HARMFUL_APPLICATION: 'Potentially Harmful App',
};

async function notifyModsUnsafeLink(interaction, url, matches) {
    if (!MOD_CHANNEL_ID) return;
    try {
        const modChannel = await client.channels.fetch(MOD_CHANNEL_ID);
        const rolePing   = MOD_ROLE_ID ? `<@&${MOD_ROLE_ID}> ` : '';
        const threats    = matches.map(m => THREAT_LABELS[m.threatType] || m.threatType).join(', ');
        const user       = interaction.user;
        await modChannel.send({ embeds: [{
            title: '🚨 Unsafe Link Blocked in Thoughts',
            color: 0xef4444,
            fields: [
                { name: 'User', value: `<@${user.id}> (${user.tag})`, inline: true },
                { name: 'Threat Type', value: threats, inline: true },
                { name: 'Flagged URL', value: `\`${url}\`` },
                {
                    name: 'How to review safely',
                    value:
                        '• **VirusTotal:** https://www.virustotal.com/gui/home/url — paste the URL there\n' +
                        '• **URLScan:** https://urlscan.io — scan without visiting\n' +
                        '• **Do not** click the link directly from this message',
                },
            ],
            timestamp: new Date().toISOString(),
        }], content: `${rolePing}A thought with a flagged link was blocked.` });
    } catch (e) {
        console.error('[BeastBot] Failed to notify mods of unsafe link:', e.message);
    }
}

// ── Discord client ────────────────────────────────────────────────────────────

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildScheduledEvents,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildEmojisAndStickers,
        GatewayIntentBits.GuildWebhooks,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildIntegrations,
        GatewayIntentBits.AutoModerationConfiguration,
        GatewayIntentBits.AutoModerationExecution,
    ],
    partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

const COUNTING_CHANNEL_ID  = '1486479498248585277';
const AI_CHANNEL_ID        = '1482956343131246673';
const BUMP_CHANNEL_ID      = '1477361149862482053';
const BACKUP_CHANNEL_ID    = process.env.BACKUP_CHANNEL_ID || '1490542501302636726';
let _discordBackupMsgId    = null;
let _lastDailyFirestoreDate = '';
const LOG_CHANNEL_ID     = '1339916490744397896';
const INTRO_CHANNEL_ID   = process.env.INTRO_CHANNEL_ID || '';
const THOUGHTS_CHANNEL_ID = '1488545515976134737';
const POOP_CHANNEL_ID     = '1534514208161403060';
const GIVEAWAY_CHANNEL_ID  = '836728871356989491';
const BUMP_INTERVAL      = 2 * 60 * 60 * 1000; // 2 hours
const DISCADIA_INTERVAL  = 24 * 60 * 60 * 1000; // 24 hours
const DISBOARD_BOT_ID    = '302050872383242240';
const DISCADIA_BOT_ID    = '1222548162741538938';
let bumpTimer     = null;
let discadiaTimer = null;
let lastBumperID  = null;

// ── Bump King (weekly leaderboard) ────────────────────────────────────────────
// Create a "Top Bumper 👑" role in Discord and paste its ID here:
const BUMP_KING_ROLE_ID = '1521821341790113862'; // Top Bumper 👑
const bumpCounts    = new Map(); // userId → { weeks: { [weekKey]: count }, allTime: number }

// ── VIP System ────────────────────────────────────────────────────────────────
//
// HOW VERIFICATION WORKS (no extra credentials needed):
//   • Boost:   detected automatically via guildMemberUpdate.premiumSinceTimestamp
//   • Twitch:  go to Server Settings → Integrations → Twitch, connect the channel,
//              and create tier roles there. Discord assigns/removes them automatically.
//              Then paste those role IDs into TWITCH_SUB_ROLES below.
//   • YouTube: same — Server Settings → Integrations → YouTube, connect the channel,
//              create membership-level roles there. Paste IDs into YT_MEMBER_ROLES below.
//   The bot watches guildMemberUpdate for those role changes and syncs VIP automatically.
//
// PERK ROLES (future):
//   VIP_PERK_ROLES is intentionally empty for now. When you're ready to let VIPs pick
//   cosmetic/access roles, create those roles in Discord and add them here with a minTier.
//   The /vip command already builds the perk panel — it just has nothing to show yet.

const VIP_ROLE_ID = '1521840170264039605';

// ── Security / Media Unlock ───────────────────────────────────────────────────
// Permanent, non-cosmetic role granted once a member passes the gradual-unlock
// checks (see checkMediaUnlockEligibility). Never removed by monthly rank resets —
// only by a mod restriction. Created by scripts/setup-security-permissions.js.
const MEDIA_UNLOCK_ROLE_ID = process.env.MEDIA_UNLOCK_ROLE_ID || '';

// Twitch roles assigned by Discord's native Twitch integration (Server Settings → Integrations → Twitch)
// The generic "Twitch Subscriber" role is given to ALL tiers — treated as a Tier 1 fallback.
const TWITCH_SUB_ROLES = [
    { id: '1521861388681744424', tier: 1 }, // Twitch Subscriber (generic — all tiers)
    { id: '1521861388681744425', tier: 1 }, // Twitch Subscriber: Tier 1
    { id: '1521861388681744426', tier: 2 }, // Twitch Subscriber: Tier 2
    { id: '1521861388681744427', tier: 3 }, // Twitch Subscriber: Tier 3
];

// YouTube membership roles assigned by Discord's native YouTube integration (Server Settings → Integrations → YouTube)
// The generic "YouTube Member" role is given to all members — treated as a Tier 1 fallback.
const YT_MEMBER_ROLES = [
    { id: '1521861436173844600', tier: 1 }, // YouTube Member (generic — all levels)
    { id: '1521865593245143210', tier: 1 }, // YouTube Member: Beastling (entry level)
    { id: '1521861436173844603', tier: 2 }, // YouTube Member: True-Beast
    { id: '1521861436173844604', tier: 3 }, // YouTube Member: Apex-Beast
];

// Perk roles — currently empty, revisit when ready. minTier: 1/2/3.
// The /vip perk panel is already built and will show these automatically once added.
const VIP_PERK_ROLES = [
    // { id: 'ROLE_ID', label: 'Perk Name', emoji: '✨', minTier: 1 },
];
let   bumpKingUserId = null;    // current role holder
let   _bumpWeekKey   = null;    // ISO week that bumpCounts was last reset for

// ── Custom Voice Channels (see "Custom VCs" section) ──────────────────────────
// The old Join-to-Create trigger is now the Waiting Room; rooms are made from the #create-a-vc panel.
const TEMP_VC_TRIGGER_ID = '1484970124292128992';
// channelId → { ownerId, ownerName, private, joinedAt: { userId: ms }, renames: [ms], deleteTimer }
const tempVoiceChannels = new Map();

// ── Reaction Roles ────────────────────────────────────────────────────────────
const REACTION_ROLES_CHANNEL_ID  = '1465784739477590088';
const reactionRoles = new Map(); // panelId → { panelId, messageId, title, description, buttons: [{ label, emoji, roleId, roleName }] }
const TZ_LABELS = {
    '-12': 'UTC-12', '-11': 'UTC-11', '-10': 'Hawaii (UTC-10)', '-9': 'Alaska (UTC-9)',
    '-8': 'Pacific (UTC-8)', '-7': 'Mountain (UTC-7)', '-6': 'Central (UTC-6)',
    '-5': 'Eastern (UTC-5)', '-4': 'Atlantic/EDT (UTC-4)', '-3': 'Brazil (UTC-3)',
    '-2': 'UTC-2', '-1': 'Azores (UTC-1)', '0': 'London GMT / UTC (winter)',
    '1': 'London BST / Paris / Berlin (UTC+1)', '2': 'Athens/Cairo (UTC+2)', '3': 'Moscow (UTC+3)',
    '4': 'Dubai (UTC+4)', '5': 'Pakistan (UTC+5)', '5.5': 'India/IST (UTC+5:30)',
    '6': 'Bangladesh (UTC+6)', '7': 'Bangkok (UTC+7)', '8': 'Singapore/Beijing (UTC+8)',
    '9': 'Tokyo/JST (UTC+9)', '10': 'Sydney (UTC+10)', '12': 'Auckland/NZT (UTC+12)',
};

// ── AFK system ────────────────────────────────────────────────────────────────
// userId → { reason, originalNickname, timestamp }
const afkUsers = new Map();

// ── Quarantine System ─────────────────────────────────────────────────────────
const QUARANTINE_ROLE_ID    = '1522001409334313030';
const QUARANTINE_CHANNEL_ID = '1522016873653207080'; // #quarantine — readable by quarantined users
const QUARANTINE_BAN_MS     = 48 * 60 * 60 * 1000; // 48 hours

// Channels exempt from the spam-rate filter (high-activity game channels)
const SPAM_EXEMPT_CHANNEL_IDS = new Set([
    '1522112363090673684', // #unscramble
    '1486479498248585277', // #counting
    '1517699652982407168', // #the-pond
]);

// userId → { timestamp, guildId, reason, responded, roles: [roleId, ...] }
const quarantinedUsers = new Map();

// userId → { msgs: [ts, ...], mentionSet: Set, mentionWindowStart: ts }
const userActivityTrack = new Map();

// ── Introductions ─────────────────────────────────────────────────────────────

async function hasIntroduced(userId) {
    if (!INTRO_CHANNEL_ID) return false;
    try {
        const ch = await client.channels.fetch(INTRO_CHANNEL_ID);
        const msgs = await ch.messages.fetch({ limit: 100 });
        return msgs.some(m =>
            m.author.id === client.user.id &&
            m.embeds.length > 0 &&
            m.content?.includes(`<@${userId}>`)
        );
    } catch (_) { return false; }
}

// ── Member Spotlight ──────────────────────────────────────────────────────────
const SPOTLIGHT_CHANNEL_ID = '401913227166089238';
let spotlightTimer = null;

// ── Member Milestones ─────────────────────────────────────────────────────────
const messageCounts        = new Map(); // userId → total message count
const messageDays          = new Map(); // userId → Map<"YYYY-MM-DD", count>
const reactionDays         = new Map(); // userId → Map<"YYYY-MM-DD", count>            (reactions given)
const emojiTally           = new Map(); // userId → Map<emojiKey, count>                 (all-time emoji tally)
const reactionEmojiDays    = new Map(); // userId → Map<"YYYY-MM-DD", Map<emoji, count>> (per-day emoji tally)
const creditedReactions    = new Set(); // `${userId}:${messageId}:${emojiKey}` — prevents react/unreact spam from awarding XP multiple times
const memberNameCache      = new Map(); // userId → displayName (populated at startup, kept fresh)
const memberCache          = new Map(); // userId → { displayName, avatarUrl } (for image generation)
const MILESTONE_THRESHOLDS = [100, 500, 1000, 2500, 5000, 10000];
const MILESTONE_EMOJIS     = ['💯', '🔥', '🏆', '⭐', '💎', '👑'];

// ── Voice time tracking ───────────────────────────────────────────────────────
const voiceStartTimes    = new Map(); // userId → { startMs, baseTotal, baseToday }
const leaderboardOwners  = new Map(); // messageId → userId (who invoked /leaderboard)
const unscrambleLbOwners = new Map(); // messageId → userId (who invoked /unscramble-leaderboard)
const voiceMinutes       = new Map(); // userId → { total: number, days: Map<"YYYY-MM-DD", minutes> }
const voiceBonusXp       = new Map(); // userId → { total: number, days: Map<"YYYY-MM-DD", xp> } — camera/stream bonus
const voiceEnhancements  = new Map(); // userId → { camera: boolean, stream: boolean, inStage: boolean }

// ── Moderation ────────────────────────────────────────────────────────────────
const infractions = new Map(); // userId → [{ type, reason, modId, timestamp }]
const tempBans    = new Map(); // userId → { guildId, expiresAt, reason }

// ── Security: gradual access + spam containment ───────────────────────────────
// Distinct calendar days ("YYYY-MM-DD") with real, rate-limited, non-duplicate activity —
// part of the media-unlock eligibility check alongside XP and account age.
const qualifyingDays  = new Map(); // userId → Set<"YYYY-MM-DD">
const mediaUnlocked   = new Map(); // userId → true (cache once MEDIA_UNLOCK_ROLE_ID is granted)
const lastXpMessageAt = new Map(); // userId → timestamp (60s XP cooldown)
const recentMessageContent = new Map(); // userId → [normalizedContent, ...] (last 5) — duplicate/copied-message XP guard
// XP-eligible message days only (rate-limited + deduped) — feeds monthlyActivityScore and
// media-unlock eligibility. Kept separate from messageDays/messageCounts, which stay an
// unthrottled raw counter so /rank, /profile, the leaderboard, and message milestones keep
// counting every message exactly like before this security update.
const xpMessageDays = new Map(); // userId → Map<"YYYY-MM-DD", count>

// caseId → { id, userId, guildId, reason, modId, status: 'restricted'|'released',
//            createdAt, releasedAt, releasedBy, timeoutDurationMs, triggerSource: 'auto'|'manual' }
const securityCases     = new Map();
let   _securityCasesLoaded = false; // guards writes until Firestore load completes
// userId → caseId — derived from securityCases, rebuilt on load/mutation. An open entry here
// freezes XP/rank progression and blocks auto-granting the media-unlock role (including on rejoin).
const restrictedMembers = new Map();

// De-duplicates automatic containment alerts into one incident per member while it's open.
// userId → { caseId, alertMessageId, reasons: Set<string>, messageIds: Set<string> }
const openSecurityIncidents = new Map();

// Tunable thresholds — defaults here, overridden at startup by botConfig/securityConfig and
// live-updated by /security config so changes don't need a redeploy.
let securityConfig = {
    xpThreshold:        240, // Silver I's XP threshold (VOICE_RANK_ROLES[2].minXp — hardcoded here since
                              // VOICE_RANK_ROLES is declared later in the file and this object literal
                              // is evaluated at module load, before that const would be initialized)
    minHours:           72,
    minDays:            3,
    mediaChannelIds:    [],   // designated media/meme/gaming channels — set via /security config media-channel
    lockdownChannelIds: [],   // default targets for /security lockdown when no channels are given
    restrictDurationMs: 10 * 60 * 1000, // default auto-containment timeout
    floodMsgCount:      5,    floodWindowMs:    10 * 1000,
    dupMsgCount:         3,    dupWindowMs:      30 * 1000, dupChannelCount: 2,
    joinSurgeCount:      5,    joinSurgeWindowMs: 60 * 1000,
    // Self-hosted NSFW image scanning (nsfwjs, runs on the bot — no third-party API).
    nsfwThreshold:       0.8,               // Porn+Hentai combined confidence (0-1) to flag an image
    nsfwTimeoutMs:       10 * 60 * 1000,    // timeout applied on every violation
    nsfwQuarantineAfter: 2,                 // violation count within nsfwWindowMs that escalates to full quarantine
    nsfwWindowMs:        7 * 24 * 60 * 60 * 1000, // rolling window for counting repeat violations
    nsfwExtraBlockedDomains: [], // mod-added, on top of the built-in NSFW_DOMAIN_BLOCKLIST
};

// Spam-containment tracking — separate from the existing quarantine-oriented userActivityTrack,
// since these are lighter/faster triggers feeding a 10-min timeout, not a full role-strip.
const spamMsgWindow     = new Map(); // userId → [{ ts, channelId, messageId }] — flood trigger
const dupContentTrack   = new Map(); // userId → [{ channelId, hash, ts, messageId }] — cross-channel duplicate trigger
const automodSeen       = new Map(); // dedupe key → ts — one AutoMod trigger fires one event per rule action
let joinTimestamps      = [];        // rolling window of recent join times — surge trigger
let _lastJoinSurgeAlertAt = 0;

// NSFW image detection — model loaded once at startup (see loadNsfwModel), null until ready.
let nsfwModel = null;
const nsfwViolations = new Map(); // userId → [{ ts, channelId, messageId }] — rolling window for escalation

// Server-wide temporary lockdown state — persisted so a restart doesn't lose an in-progress incident.
let lockdownState = {
    active:          false,
    channelIds:      [],
    savedOverwrites: {}, // channelId → { roleId → { allow: string|null, deny: string|null } } (only the fields lockdown itself touched)
    startedBy:       null,
    startedAt:       null,
    reason:          null,
};

// ── Counting game ─────────────────────────────────────────────────────────────
let countingState = {
    current: 0,        // current count (0 = not started / just reset)
    lastUserId: null,  // userId who sent the last correct number
    record: 0,         // all-time highest count reached before a fail
    wallOfShame: [],   // [userId, ...] — unique user IDs, ordered by first ruin
    _loaded: false,    // true once state has been loaded from backup — guards shutdown save
};
let _countingQuickMsgId = null; // Discord message ID for the rapid counting quick-save
const countingBotDeletedIds = new Set(); // message IDs the bot deleted for enforcement (prevents false count-back resets)
const voiceRankRoleCache = new Map(); // roleName → Role object
const rankAchievements   = new Map(); // userId → { highestRankIdx: number, apexCount: number, hitApexThisMonth: boolean }
const AFK_CHANNEL_ID     = process.env.AFK_CHANNEL_ID || '';
// Voice channels that don't earn XP — private/excluded channels
const NO_XP_VC_IDS = new Set(['1017862214083952671']); // owner's private channel


const VOICE_RANK_ROLES = [
    { id: '1486023901330018335', name: '🥉 Bronze I',      minXp: 0      },
    { id: '1486023902231527597', name: '🥉 Bronze II',     minXp: 80     },
    { id: '1486023903150342204', name: '🥈 Silver I',      minXp: 240    },
    { id: '1486023903691276408', name: '🥈 Silver II',     minXp: 500    },
    { id: '1486023904412569660', name: '🥇 Gold I',        minXp: 850    },
    { id: '1486023904777470204', name: '🥇 Gold II',       minXp: 1700   },
    { id: '1486023905867993168', name: '💠 Platinum',      minXp: 3500   },
    { id: '1486023907004911808', name: '💎 Diamond',       minXp: 5500   },
    { id: '1486023909181751296', name: '🔥 Master',        minXp: 8000   },
    { id: '1486023909944983592', name: '⚔️ Grandmaster',   minXp: 13000  },
    { id: '1486023910205165579', name: '👑 Apex Predator', minXp: 20000  },
];

// 1 message = 1 equivalent voice minute → 60 msgs ≡ 1h in VC
const MSGS_TO_MIN = 1;
const REACTION_XP_DAILY_CAP = 50; // max XP from reactions per day per user

// Discord.me: fires at the start of each 6-hour bump window (00:00, 06:00, 12:00, 18:00 UTC)
// DISABLED — Discord.me reminder removed; only Disboard bump remains active
// function scheduleDiscordMeReminder() {
//     const now         = new Date();
//     const currentHour = now.getUTCHours();
//     const nextWindow  = [0, 6, 12, 18].find(h => h > currentHour);
//     const next        = new Date(now);
//
//     if (nextWindow !== undefined) {
//         next.setUTCHours(nextWindow, 0, 0, 0);
//     } else {
//         next.setUTCDate(next.getUTCDate() + 1);
//         next.setUTCHours(0, 0, 0, 0);
//     }
//
//     setTimeout(async () => {
//         try {
//             const channel = await client.channels.fetch(BUMP_CHANNEL_ID);
//             await channel.send('⏰ New bump window open! Head to <https://discord.me/dashboard#bumpModal> to bump the server on Discord.me.');
//             console.log('[BeastBot] 🔔 Sent Discord.me bump reminder');
//         } catch (e) {
//             console.error('[BeastBot] Failed to send Discord.me bump reminder:', e.message);
//         }
//         scheduleDiscordMeReminder();
//     }, next - now);
//
//     console.log(`[BeastBot] Discord.me bump reminder scheduled for ${next.toUTCString()}`);
// }

// Discadia: posts a reminder with a confirm button; timer starts when button is clicked
// DISABLED — Discadia reminder removed; only Disboard bump remains active
// async function postDiscadiaReminder() {
//     try {
//         const channel = await client.channels.fetch(BUMP_CHANNEL_ID);
//         const row = new ActionRowBuilder().addComponents(
//             new ButtonBuilder()
//                 .setCustomId('discadia:bumped')
//                 .setLabel('✅ I bumped it')
//                 .setStyle(ButtonStyle.Success),
//         );
//         await channel.send({
//             content: '⏰ Time to bump on Discadia! <https://discadia.com/bump/truebeasts/>',
//             components: [row],
//         });
//         console.log('[BeastBot] 🔔 Sent Discadia bump reminder');
//     } catch (e) {
//         console.error('[BeastBot] Failed to send Discadia bump reminder:', e.message);
//     }
// }
//
// function scheduleDiscadiaReminder(delayMs = DISCADIA_INTERVAL) {
//     if (discadiaTimer) clearTimeout(discadiaTimer);
//     const fireAt = Date.now() + delayMs;
//     firestoreSet('botConfig', 'discadiaTimer', { fireAt, updatedAt: new Date().toISOString() });
//     discadiaTimer = setTimeout(postDiscadiaReminder, delayMs);
//     console.log(`[BeastBot] Discadia bump reminder scheduled for ${new Date(fireAt).toUTCString()}`);
// }

function scheduleBumpReminder(bumperId) {
    if (bumperId) lastBumperID = bumperId;
    if (bumpTimer) clearTimeout(bumpTimer);
    const fireAt = Date.now() + BUMP_INTERVAL;
    firestoreSet('botConfig', 'disboardTimer', { fireAt, bumperId: lastBumperID ?? null, updatedAt: new Date().toISOString() });
    bumpTimer = setTimeout(async () => {
        if (botFeatures.bumpReminders === false) { console.log('[BeastBot] Bump Reminders disabled — skipping'); return; }
        try {
            const channel = await client.channels.fetch(BUMP_CHANNEL_ID);
            const ping = lastBumperID ? ` <@${lastBumperID}>` : '';
            await channel.send(`⏰ Time to bump!${ping} Run \`/bump\` to keep the server visible on Disboard.`);
            console.log('[BeastBot] 🔔 Sent Disboard bump reminder');
        } catch (e) {
            console.error('[BeastBot] Failed to send bump reminder:', e.message);
        }
    }, BUMP_INTERVAL);
    console.log(`[BeastBot] Disboard bump reminder scheduled for ${new Date(fireAt).toUTCString()}`);
}

// ── Bump leaderboard helpers ──────────────────────────────────────────────────

function getISOWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day); // nearest Thursday (ISO week anchor)
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function weekKeyToMonday(weekKey) {
    try {
        const [year, week] = weekKey.split('-W').map(Number);
        const jan4 = new Date(Date.UTC(year, 0, 4));
        const startOfWeek1 = new Date(jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * 86400000);
        return new Date(startOfWeek1.getTime() + (week - 1) * 7 * 86400000);
    } catch { return null; }
}

function recordBump(userId) {
    if (!userId) return;
    const weekKey = getISOWeekKey();
    const data = bumpCounts.get(userId) || { weeks: {}, allTime: 0 };
    data.weeks[weekKey] = (data.weeks[weekKey] || 0) + 1;
    data.allTime = (data.allTime || 0) + 1;
    bumpCounts.set(userId, data);
    saveBumpCounts().catch(() => {});
}

async function saveBumpCounts() {
    const weekKey = getISOWeekKey();
    const weekCounts = {};
    const allTimeCounts = {};
    for (const [uid, data] of bumpCounts) {
        if (data.weeks[weekKey]) weekCounts[uid] = data.weeks[weekKey];
        if (data.allTime) allTimeCounts[uid] = data.allTime;
    }
    await firestoreSet('botConfig', 'bumpLeaderboard', {
        weekKey,
        kingUserId:     bumpKingUserId ?? '',
        weekCounts:     JSON.stringify(weekCounts),
        allTimeCounts:  JSON.stringify(allTimeCounts),
    });
}

async function checkWeeklyBumpReset(guild) {
    const currentWeek = getISOWeekKey();
    if (_bumpWeekKey === currentWeek) return;

    const oldWeek = _bumpWeekKey;
    _bumpWeekKey = currentWeek;

    if (!oldWeek) {
        // First run — just record the current week with no announcement
        await saveBumpCounts().catch(() => {});
        return;
    }

    // Gather last week's counts
    const entries = [];
    for (const [uid, data] of bumpCounts) {
        const count = data.weeks[oldWeek] || 0;
        if (count > 0) entries.push({ uid, count });
    }
    entries.sort((a, b) => b.count - a.count);
    const top = entries[0] ?? null;

    // Post leaderboard to bump channel
    try {
        const channel = await client.channels.fetch(BUMP_CHANNEL_ID);
        const monday = weekKeyToMonday(oldWeek);
        const weekLabel = monday
            ? monday.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
            : oldWeek;

        if (entries.length > 0) {
            const medals = ['🥇', '🥈', '🥉'];
            const lines = entries.slice(0, 10).map(({ uid, count }, i) => {
                const prefix = medals[i] || `**${i + 1}.**`;
                return `${prefix} <@${uid}> — **${count}** bump${count === 1 ? '' : 's'}`;
            });
            const crownLine = top
                ? `👑 <@${top.uid}> is this week's **Top Bumper** with **${top.count}** bump${top.count === 1 ? '' : 's'}!`
                : '';
            await channel.send({
                content: crownLine,
                embeds: [{
                    color: 0x5865f2,
                    title: '🏆 Weekly Bump Leaderboard',
                    description: lines.join('\n'),
                    footer: { text: `Week of ${weekLabel} · New week starting now — keep bumping!` },
                    timestamp: new Date().toISOString(),
                }],
            });
            console.log(`[BeastBot] Posted weekly bump leaderboard for ${oldWeek}`);
        }
    } catch (e) {
        console.error('[BeastBot] Failed to post bump leaderboard:', e.message);
    }

    // Reassign the Bump King role
    if (BUMP_KING_ROLE_ID && guild) {
        if (bumpKingUserId && bumpKingUserId !== top?.uid) {
            try {
                const oldKing = await guild.members.fetch(bumpKingUserId);
                await oldKing.roles.remove(BUMP_KING_ROLE_ID);
            } catch (_) {}
        }
        if (top?.uid) {
            try {
                const newKing = await guild.members.fetch(top.uid);
                await newKing.roles.add(BUMP_KING_ROLE_ID);
            } catch (_) {}
        }
        bumpKingUserId = top?.uid ?? null;
    }

    await saveBumpCounts().catch(() => {});
    console.log(`[BeastBot] Weekly bump reset — top bumper: ${top?.uid ?? 'none'} (${top?.count ?? 0} bumps)`);
}

// ── Quarantine helpers ────────────────────────────────────────────────────────

// Returns a reason string if Discord's own signals flag this member, otherwise null.
function discordSignalReason(member) {
    const uFlags = member.user.flags;
    const mFlags = member.flags;
    if (uFlags?.has(UserFlags.Spammer))    return 'Discord signal: unusual account activity (Spammer)';
    if (uFlags?.has(UserFlags.Quarantined)) return 'Discord signal: account quarantined by Discord';
    if (mFlags?.has(GuildMemberFlags.AutomodQuarantinedUsernameOrGuildNickname)) return 'Discord AutoMod: quarantined username';
    if (mFlags?.has(GuildMemberFlags.AutomodQuarantinedBio))                     return 'Discord AutoMod: quarantined bio';
    const dmUntil = member.unusualDmActivityUntil ?? null;
    if (dmUntil && new Date(dmUntil).getTime() > Date.now()) return 'Discord signal: unusual DM activity';
    return null;
}

// moderator — display name/tag of the mod who manually added the role, or null for auto-quarantine
// extra.userNotice — replaces the generic "confirm you're human" line in the quarantine channel
// extra.fields     — embed fields added to the mod alert + log (e.g. the AutoMod-blocked message)
async function quarantineUser(guild, member, reason, moderator = null, extra = {}) {
    if (quarantinedUsers.has(member.id)) return;
    if (member.user.bot) return;

    // Collect roles and register synchronously before any await — prevents concurrent calls
    // from all passing the guard and overwriting each other's saved role list.
    const rolesToSave = member.roles.cache
        .filter(r => r.id !== guild.roles.everyone.id && r.id !== QUARANTINE_ROLE_ID && !r.managed)
        .map(r => r.id);
    quarantinedUsers.set(member.id, {
        timestamp: Date.now(),
        guildId:   guild.id,
        reason,
        responded: false,
        roles:     rolesToSave,
    });

    try {
        // Strip all non-managed roles so quarantine fully locks the account
        if (rolesToSave.length > 0) {
            await member.roles.remove(rolesToSave, `Quarantine: stripping roles`).catch(() => {});
        }

        // Disconnect from voice if currently connected
        if (member.voice?.channelId) {
            await member.voice.disconnect('Quarantined').catch(() => {});
        }

        // Only add the role when the bot is doing the quarantine; manual adds already have it
        if (!member.roles.cache.has(QUARANTINE_ROLE_ID)) {
            await member.roles.add(QUARANTINE_ROLE_ID, `Auto-quarantine: ${reason}`);
        }
        // Tell the user in the quarantine channel (must be a channel they can still read)
        if (QUARANTINE_CHANNEL_ID) {
            const qCh = await client.channels.fetch(QUARANTINE_CHANNEL_ID).catch(() => null);
            if (qCh) await qCh.send(extra.userNotice || `Hello <@${member.id}>! Your account has been flagged for suspicious activity. Please confirm you're human.`);
        }
        // Notify mods with saved role list and one-click unquarantine button
        if (MOD_CHANNEL_ID) {
            const modCh = await client.channels.fetch(MOD_CHANNEL_ID).catch(() => null);
            if (modCh) {
                const roleList = rolesToSave.length
                    ? `\n**Stripped roles:** ${rolesToSave.map(id => `<@&${id}>`).join(', ')}`
                    : '';
                const modDesc = moderator
                    ? `🚨 <@${member.id}> was **manually quarantined** by **${moderator}**\nReason: ${reason}${roleList}\n\nThe 48h auto-ban countdown has started.`
                    : `🚨 <@${member.id}> was **auto-quarantined**\nReason: ${reason}${roleList}\n\nIf this was a mistake, click **Unquarantine** below — their roles will be restored automatically.`;
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`quarantine:unquarantine:${member.id}`)
                        .setLabel('✅ Unquarantine & Restore Roles')
                        .setStyle(ButtonStyle.Success),
                );
                await modCh.send({ embeds: [buildLogEmbed({ color: 0xFF6B00, user: member.user, description: modDesc, fields: extra.fields || [] })], components: [row] });
            }
        }
        await sendLog(guild, buildLogEmbed({
            color:       0xFF6B00,
            user:        member.user,
            description: moderator
                ? `🚨 <@${member.id}> was **manually quarantined** by **${moderator}**\nReason: ${reason}`
                : `🚨 <@${member.id}> was **auto-quarantined**\nReason: ${reason}`,
            fields: extra.fields || [],
        }));
        console.log(`[BeastBot] 🚨 Quarantined ${member.user.tag}: ${reason}${moderator ? ` (by ${moderator})` : ''}`);
    } catch (e) {
        console.error(`[BeastBot] Failed to quarantine ${member.user.tag}:`, e.message);
    }
}

// Lifts quarantine: removes the role, restores saved roles, cleans up state.
// modTag — display name/tag of whoever triggered the unquarantine (or null for auto/manual role removal).
async function unquarantineUser(guild, member, modTag = null) {
    const qData = quarantinedUsers.get(member.id);
    quarantinedUsers.delete(member.id); // delete first to prevent re-entry from guildMemberUpdate

    try {
        if (member.roles.cache.has(QUARANTINE_ROLE_ID)) {
            await member.roles.remove(QUARANTINE_ROLE_ID, 'Unquarantine').catch(() => {});
        }

        const restoredRoles = [];
        for (const roleId of (qData?.roles || [])) {
            const role = guild.roles.cache.get(roleId);
            if (!role || role.managed) continue;
            await member.roles.add(roleId, 'Unquarantine: restoring roles').catch(() => {});
            restoredRoles.push(roleId);
        }

        const roleList = restoredRoles.length ? `\n**Restored roles:** ${restoredRoles.map(id => `<@&${id}>`).join(', ')}` : '';
        const byLine   = modTag ? ` by **${modTag}**` : '';
        await sendLog(guild, buildLogEmbed({
            color:       0x00CC44,
            user:        member.user,
            description: `✅ <@${member.id}> was **unquarantined**${byLine}${roleList}`,
        }));
        console.log(`[BeastBot] ✅ Unquarantined ${member.user.tag}${modTag ? ` (by ${modTag})` : ''}`);
    } catch (e) {
        console.error(`[BeastBot] Failed to unquarantine ${member.user.tag}:`, e.message);
    }
}

async function checkQuarantineExpiry() {
    const now = Date.now();
    for (const [userId, data] of quarantinedUsers) {
        if (data.responded) continue;
        if (now - data.timestamp < QUARANTINE_BAN_MS) continue;
        const guild = client.guilds.cache.get(data.guildId);
        if (!guild) { quarantinedUsers.delete(userId); continue; }
        try {
            const user = await client.users.fetch(userId).catch(() => null);
            await guild.members.ban(userId, {
                reason: 'Auto-ban: quarantined account did not respond within 48 hours (suspected bot/spam)',
                deleteMessageSeconds: 86400,
            });
            quarantinedUsers.delete(userId);
            await sendLog(guild, buildLogEmbed({
                color:       0xFF0000,
                user:        user || { id: userId, tag: userId, username: userId, displayAvatarURL: () => '' },
                description: `🔨 <@${userId}> was **auto-banned** — no response after 48h quarantine\nOriginal reason: ${data.reason}`,
            }));
            console.log(`[BeastBot] 🔨 Auto-banned quarantined user ${userId} (48h no response)`);
        } catch (e) {
            console.error(`[BeastBot] Failed to auto-ban quarantined user ${userId}:`, e.message);
            quarantinedUsers.delete(userId);
        }
    }
}

// ── Security containment + media-unlock helpers ───────────────────────────────
// Shared by /security restrict and every automatic spam-containment trigger, so mods and
// automation produce the exact same durable, reviewable case.
async function applySecurityRestriction(member, reason, { durationMs = securityConfig.restrictDurationMs, triggerSource = 'auto', modId = null } = {}) {
    const guild  = member.guild;
    const userId = member.id;
    let timeoutOk = true;
    try {
        await member.timeout(Math.min(durationMs, 28 * 24 * 60 * 60 * 1000), reason);
    } catch (e) {
        timeoutOk = false;
        console.error(`[Security] Failed to timeout ${member.user?.tag || userId}:`, e.message);
        await sendLog(guild, buildLogEmbed({
            color: 0xFF0000, user: member.user,
            description: `⚠️ **Security containment failed** for <@${userId}> — could not apply timeout.\nReason: ${reason}\nError: ${e.message}`,
        })).catch(() => {});
    }

    // Reuse an existing open case instead of opening a duplicate for the same member.
    const existingCaseId = restrictedMembers.get(userId);
    let caseObj = existingCaseId ? securityCases.get(existingCaseId) : null;
    if (!caseObj) {
        caseObj = {
            id: makeCaseId(), userId, guildId: guild.id, reason, modId,
            status: 'restricted', createdAt: Date.now(), releasedAt: null, releasedBy: null,
            timeoutDurationMs: durationMs, triggerSource,
        };
        securityCases.set(caseObj.id, caseObj);
        restrictedMembers.set(userId, caseObj.id);
        await saveSecurityCases();
    }

    await postOrUpdateIncidentAlert(guild, member, caseObj, reason);
    await sendLog(guild, buildLogEmbed({
        color: 0xFF6B00, user: member.user,
        description: modId
            ? `🔒 <@${userId}> was **restricted** by <@${modId}>\nReason: ${reason}`
            : `🔒 <@${userId}> was **auto-restricted**\nReason: ${reason}${timeoutOk ? '' : ' (timeout failed — see above)'}`,
    })).catch(() => {});

    return caseObj;
}

// Posts a fresh incident embed, or edits the existing one for this member — de-dupes
// multiple automatic triggers firing for the same person into a single alert.
async function postOrUpdateIncidentAlert(guild, member, caseObj, reason, extraMessageIds = []) {
    if (!MOD_CHANNEL_ID) return;
    const userId = member.id;
    const modCh  = await client.channels.fetch(MOD_CHANNEL_ID).catch(() => null);
    if (!modCh) return;

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`secrelease:${caseObj.id}`).setLabel('✅ Release').setStyle(ButtonStyle.Success),
    );

    let incident = openSecurityIncidents.get(userId);
    if (incident && incident.caseId === caseObj.id) {
        incident.reasons.add(reason);
        for (const id of extraMessageIds) incident.messageIds.add(id);
        try {
            const msg = await modCh.messages.fetch(incident.alertMessageId);
            await msg.edit({
                embeds: [buildLogEmbed({
                    color: 0xFF6B00, user: member.user,
                    description: `🚨 <@${userId}> — **security incident** (case \`${caseObj.id}\`)\n` +
                        [...incident.reasons].map(r => `• ${r}`).join('\n') +
                        (incident.messageIds.size ? `\nMessages flagged: ${incident.messageIds.size}` : '') +
                        `\n\nClick Release below once reviewed.`,
                })],
                components: [row],
            });
            return;
        } catch (_) { /* alert message gone — fall through and post a new one */ }
    }

    const sent = await modCh.send({
        embeds: [buildLogEmbed({
            color: 0xFF6B00, user: member.user,
            description: `🚨 <@${userId}> — **security incident** (case \`${caseObj.id}\`)\nReason: ${reason}\n\nClick Release below once reviewed.`,
        })],
        components: [row],
    }).catch(() => null);
    if (sent) {
        openSecurityIncidents.set(userId, { caseId: caseObj.id, alertMessageId: sent.id, reasons: new Set([reason]), messageIds: new Set(extraMessageIds) });
    }
}

async function releaseSecurityRestriction(guild, userId, reason, modId) {
    const caseId  = restrictedMembers.get(userId);
    const caseObj = caseId ? securityCases.get(caseId) : null;
    if (!caseObj) return null;

    caseObj.status        = 'released';
    caseObj.releasedAt    = Date.now();
    caseObj.releasedBy    = modId;
    caseObj.releaseReason = reason;
    restrictedMembers.delete(userId);
    openSecurityIncidents.delete(userId);
    await saveSecurityCases();

    const member = await guild.members.fetch(userId).catch(() => null);
    if (member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now()) {
        await member.timeout(null, reason || 'Security restriction released').catch(() => {});
    }
    const user = member?.user || await client.users.fetch(userId).catch(() => null) || { id: userId, tag: userId, username: userId, displayAvatarURL: () => '' };
    await sendLog(guild, buildLogEmbed({
        color: 0x00CC44, user,
        description: `✅ <@${userId}> was **released** from security restriction${modId ? ` by <@${modId}>` : ''}\nReason: ${reason || 'No reason provided'}`,
    })).catch(() => {});

    // Re-check media-unlock now that the case is closed — they may already qualify.
    if (member) checkMediaUnlockEligibility(member).catch(() => {});

    return caseObj;
}

// ── Media unlock eligibility ──────────────────────────────────────────────────
function hasMediaUnlock(member) {
    return !!MEDIA_UNLOCK_ROLE_ID && member.roles.cache.has(MEDIA_UNLOCK_ROLE_ID);
}

async function checkMediaUnlockEligibility(member) {
    if (!MEDIA_UNLOCK_ROLE_ID || member.user?.bot) return;
    const userId = member.id;
    if (mediaUnlocked.get(userId)) return;
    if (member.roles.cache.has(MEDIA_UNLOCK_ROLE_ID)) { mediaUnlocked.set(userId, true); return; }
    if (restrictedMembers.has(userId)) return; // open case — never auto-restore, even on rejoin
    if (!member.joinedTimestamp) return;
    if (Date.now() - member.joinedTimestamp < securityConfig.minHours * 3600 * 1000) return;
    const days = qualifyingDays.get(userId);
    if (!days || days.size < securityConfig.minDays) return;
    if (monthlyActivityScore(userId) < securityConfig.xpThreshold) return;

    try {
        await member.roles.add(MEDIA_UNLOCK_ROLE_ID, 'Security: gradual-unlock eligibility met');
        mediaUnlocked.set(userId, true);
        console.log(`[Security] 🔓 Granted media unlock to ${member.user?.tag || userId}`);
    } catch (e) {
        console.error(`[Security] Failed to grant media unlock to ${userId}:`, e.message);
    }
}

// Periodic sweep (every 5 min) — catches members who become time-eligible without a fresh
// message (XP + days already met earlier, only the 72h clock needed to run out).
async function sweepMediaUnlockEligibility(guild) {
    if (!MEDIA_UNLOCK_ROLE_ID) return;
    for (const [userId, days] of qualifyingDays) {
        if (mediaUnlocked.get(userId)) continue;
        if (days.size < securityConfig.minDays) continue;
        const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
        if (!member || member.user.bot) continue;
        await checkMediaUnlockEligibility(member);
    }
}

// ── Lockdown / restore ────────────────────────────────────────────────────────
// Only touches the specific overwrite fields it sets — restore re-applies exactly those
// saved field values, so unrelated overwrite edits made mid-incident by a mod aren't clobbered.
const LOCKDOWN_PERMS = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads'];

async function applyLockdown(guild, channelIds, reason, modId) {
    const everyoneId = guild.roles.everyone.id;
    const applied = [];
    for (const chId of channelIds) {
        const ch = guild.channels.cache.get(chId) || await guild.channels.fetch(chId).catch(() => null);
        if (!ch?.permissionOverwrites) continue;
        const existing = ch.permissionOverwrites.cache.get(everyoneId);
        const savedFields = {};
        for (const perm of LOCKDOWN_PERMS) {
            const flag = PermissionFlagsBits[perm];
            savedFields[perm] = existing?.deny.has(flag) ? false : (existing?.allow.has(flag) ? true : null);
        }
        lockdownState.savedOverwrites[chId] = lockdownState.savedOverwrites[chId] || {};
        lockdownState.savedOverwrites[chId][everyoneId] = savedFields;
        await ch.permissionOverwrites.edit(everyoneId, {
            SendMessages: false, SendMessagesInThreads: false, CreatePublicThreads: false,
        }, { reason: `Lockdown: ${reason}` }).catch(e => console.error(`[Security] Lockdown edit failed for ${chId}:`, e.message));
        applied.push(chId);
    }
    lockdownState.active     = true;
    lockdownState.channelIds = [...new Set([...lockdownState.channelIds, ...applied])];
    lockdownState.startedBy  = modId;
    lockdownState.startedAt  = Date.now();
    lockdownState.reason     = reason;
    await saveLockdownState();
    return applied;
}

async function restoreLockdown(guild) {
    if (!lockdownState.active) return [];
    const restored = [];
    for (const chId of lockdownState.channelIds) {
        const ch    = guild.channels.cache.get(chId) || await guild.channels.fetch(chId).catch(() => null);
        const saved = lockdownState.savedOverwrites[chId];
        if (!ch || !saved) continue;
        for (const [roleId, fields] of Object.entries(saved)) {
            await ch.permissionOverwrites.edit(roleId, fields, { reason: 'Lockdown restore' })
                .catch(e => console.error(`[Security] Restore edit failed for ${chId}/${roleId}:`, e.message));
        }
        restored.push(chId);
    }
    lockdownState.active          = false;
    lockdownState.channelIds      = [];
    lockdownState.savedOverwrites = {};
    lockdownState.startedBy       = null;
    lockdownState.startedAt       = null;
    lockdownState.reason          = null;
    await saveLockdownState();
    return restored;
}

// ── NSFW image detection (self-hosted via nsfwjs — no third-party API, no per-image cost) ──
// Known gap: only scans direct file attachments, not images from embedded link previews
// (those arrive on a later messageUpdate, not synchronously) — flag if that needs covering too.

async function loadNsfwModel() {
    try {
        nsfwModel = await nsfwjs.load();
        console.log('[BeastBot] 🔞 NSFW detection model loaded');
    } catch (e) {
        console.error('[BeastBot] Failed to load NSFW model — image scanning disabled:', e.message);
        nsfwModel = null;
    }
}

const NSFW_IMAGE_EXT = /\.(png|jpe?g|webp|gif)(\?.*)?$/i;
const NSFW_MAX_DIM   = 512; // downscale before decoding — keeps CPU inference fast on Fly's shared machine

// Fetches + decodes an image and returns nsfwjs class predictions, or null on any failure
// (corrupt image, unsupported format, fetch error, etc. — fails open, never blocks the message).
async function classifyImageUrl(url) {
    if (!nsfwModel) return null;
    let tensor;
    try {
        const img   = await loadImage(url);
        const scale = Math.min(1, NSFW_MAX_DIM / Math.max(img.width, img.height));
        const w     = Math.max(1, Math.round(img.width * scale));
        const h     = Math.max(1, Math.round(img.height * scale));
        const canvas = createCanvas(w, h);
        const ctx    = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const rgb = new Uint8Array(w * h * 3);
        for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
            rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2];
        }
        tensor = tf.tensor3d(rgb, [h, w, 3]);
        return await nsfwModel.classify(tensor);
    } catch (e) {
        console.error(`[Security] NSFW classify failed for ${url}:`, e.message);
        return null;
    } finally {
        tensor?.dispose();
    }
}

// Scans a message's image attachments; deletes + contains on a match. Returns true if the
// message was handled (deleted) — callers should stop further processing on that message.
async function checkMessageForNsfwContent(message) {
    if (botFeatures.nsfwDetection === false || !nsfwModel) return false;
    if (!message.attachments?.size) return false;

    const images = [...message.attachments.values()].filter(a =>
        (a.contentType && a.contentType.startsWith('image/')) ||
        (!a.contentType && NSFW_IMAGE_EXT.test(a.name || '')));
    if (images.length === 0) return false;

    for (const att of images) {
        const predictions = await classifyImageUrl(att.url);
        if (!predictions) continue;
        const porn   = predictions.find(p => p.className === 'Porn')?.probability   || 0;
        const hentai = predictions.find(p => p.className === 'Hentai')?.probability || 0;
        const score  = porn + hentai;
        if (score < securityConfig.nsfwThreshold) continue;

        await handleNsfwViolation(message, predictions, score);
        return true;
    }
    return false;
}

// Known adult-content domains — necessarily an incomplete list (new sites appear constantly),
// but catches the large majority of mainstream porn platforms instantly and reliably, with no
// classifier needed. Mods can extend it live with /security config nsfw-domain add.
const NSFW_DOMAIN_BLOCKLIST = [
    'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'redtube.com',
    'youporn.com', 'motherless.com', 'spankbang.com', 'tnaflix.com', 'youjizz.com',
    'chaturbate.com', 'brazzers.com', 'txxx.com', 'eporner.com', 'thumbzilla.com',
    'porntrex.com', 'hclips.com', 'tube8.com', 'rule34.xxx', 'e621.net',
    'gelbooru.com', 'hentaihaven.xxx', 'nhentai.net', 'fapello.com', 'spankwire.com',
    'beeg.com', 'xxxymovies.com', 'porndig.com', 'hqporner.com', 'porn.com',
    'camsoda.com', 'stripchat.com', 'bongacams.com', 'livejasmin.com', 'myfreecams.com',
];
const NSFW_URL_REGEX        = /https?:\/\/[^\s<>"']+/gi;
const NSFW_DIRECT_MEDIA_EXT = /\.(gif|png|jpe?g|webp)(\?\S*)?$/i;

function extractHostname(url) {
    try { return new URL(url).hostname.replace(/^www\./i, '').toLowerCase(); } catch { return null; }
}

// Checks every link in a message: known adult domains are blocked outright (no classifier
// needed); direct image/GIF URLs not on that list are run through the same image classifier
// used for attachments. Applies to everyone — this is a content policy, not a rank gate, so
// there's no Verified/Mod exemption here (that exemption only applies to the separate AutoMod
// rule that gates ordinary links by rank).
async function checkMessageForNsfwLinks(message) {
    if (botFeatures.nsfwDetection === false) return false;
    const urls = message.content?.match(NSFW_URL_REGEX);
    if (!urls) return false;

    for (const url of urls) {
        const domain = extractHostname(url);
        if (!domain) continue;
        if (NSFW_DOMAIN_BLOCKLIST.includes(domain) || securityConfig.nsfwExtraBlockedDomains?.includes(domain)) {
            await handleNsfwViolation(message, [{ className: 'BlockedDomain', probability: 1 }], 1,
                `Link to a known adult-content site (${domain})`);
            return true;
        }
    }

    if (nsfwModel) {
        for (const url of urls) {
            if (!NSFW_DIRECT_MEDIA_EXT.test(url)) continue;
            const predictions = await classifyImageUrl(url);
            if (!predictions) continue;
            const porn   = predictions.find(p => p.className === 'Porn')?.probability   || 0;
            const hentai = predictions.find(p => p.className === 'Hentai')?.probability || 0;
            const score  = porn + hentai;
            if (score < securityConfig.nsfwThreshold) continue;
            await handleNsfwViolation(message, predictions, score);
            return true;
        }
    }
    return false;
}

async function handleNsfwViolation(message, predictions, score, reasonOverride = null) {
    const guild  = message.guild;
    const member = message.member;
    const userId = message.author.id;

    const deleted = await message.delete().then(() => true).catch(() => false);
    if (!deleted) {
        await sendLog(guild, buildLogEmbed({
            color: 0xFF0000, user: message.author,
            description: `⚠️ **Enforcement failed**: could not delete flagged NSFW content from <@${userId}> in <#${message.channelId}> (missing permissions?) — message ID \`${message.id}\``,
        })).catch(() => {});
    }

    const reason = reasonOverride || `NSFW image detected (${(score * 100).toFixed(1)}% confidence) in #${message.channel?.name || message.channelId}`;
    addInfraction(userId, 'nsfw-content', reason, 'AUTO');

    // Track violations in a rolling window to decide whether this escalates to quarantine.
    const now = Date.now();
    const hits = (nsfwViolations.get(userId) || []).filter(h => now - h.ts < securityConfig.nsfwWindowMs);
    hits.push({ ts: now, channelId: message.channelId, messageId: message.id });
    nsfwViolations.set(userId, hits);

    await sendLog(guild, buildLogEmbed({
        color: 0xFF0000, user: message.author,
        description: `🔞 <@${userId}>'s image was **auto-deleted** — ${reason}\n` +
            predictions.map(p => `${p.className}: ${(p.probability * 100).toFixed(1)}%`).join(' · ') +
            `\nViolations in the last ${Math.round(securityConfig.nsfwWindowMs / 86400000)} days: **${hits.length}**`,
    })).catch(() => {});

    if (!member) return;

    if (hits.length >= securityConfig.nsfwQuarantineAfter) {
        // Repeat offense within the window — full quarantine; only a mod's Unquarantine click
        // lifts it, so this is exactly the "explain themselves or stay quarantined" flow.
        await quarantineUser(guild, member,
            `Repeated NSFW content: ${hits.length} violations within ${Math.round(securityConfig.nsfwWindowMs / 86400000)} days`);
    } else {
        await applySecurityRestriction(member, reason, { durationMs: securityConfig.nsfwTimeoutMs, triggerSource: 'auto' });
    }
}

async function postMemberSpotlight() {
    try {
        const channel = await client.channels.fetch(SPOTLIGHT_CHANNEL_ID);
        const guild   = channel.guild;
        await guild.members.fetch();
        const eligible = guild.members.cache.filter(m =>
            !m.user.bot &&
            m.id !== OWNER_DISCORD_ID &&
            m.joinedTimestamp < Date.now() - 7 * 24 * 60 * 60 * 1000 // joined at least a week ago
        );
        if (eligible.size === 0) return;
        const picked = eligible.random();
        const roles  = picked.roles.cache
            .filter(r => r.id !== guild.id) // exclude @everyone
            .sort((a, b) => b.position - a.position)
            .first(3)
            .map(r => `<@&${r.id}>`)
            .join(', ');
        const joinDate   = `<t:${Math.floor(picked.joinedTimestamp / 1000)}:R>`;
        const accountAge = `<t:${Math.floor(picked.user.createdTimestamp / 1000)}:R>`;

        const embed = {
            color: 0x22c55e,
            author: {
                name: '⭐ Member Spotlight',
                icon_url: guild.iconURL({ dynamic: true }),
            },
            title: picked.displayName,
            thumbnail: { url: picked.user.displayAvatarURL({ dynamic: true, size: 256 }) },
            description:
                `This week's spotlight is on **${picked.displayName}**! 🎉\n\n` +
                `This is a chance for the community to get to know each other better. ` +
                `${picked.displayName}, feel free to share a bit about yourself - what you're into, what games you play, ` +
                `or anything you'd like people to know!`,
            fields: [
                { name: '🗓️ Joined Server', value: joinDate, inline: true },
                { name: '📅 Account Created', value: accountAge, inline: true },
                { name: '🏷️ Roles', value: roles || 'None yet!', inline: false },
            ],
            footer: { text: 'Member Spotlight - every week a new community member gets the stage' },
            timestamp: new Date().toISOString(),
        };

        await channel.send({
            content: `Hey ${picked}! You've been selected for this week's **Member Spotlight** 🌟`,
            embeds: [embed],
        });
        console.log(`[BeastBot] 🌟 Member Spotlight: ${picked.user.tag}`);
    } catch (e) {
        console.error('[BeastBot] Member Spotlight failed:', e.message);
    }
}

function scheduleSpotlight() {
    const now  = new Date();
    const next = new Date(now);
    // Find next Thursday at 12:00 UTC
    const dayOfWeek = now.getUTCDay(); // 0=Sun, 4=Thu
    let daysUntilThursday = (4 - dayOfWeek + 7) % 7;
    // If it's Thursday but past noon, go to next week
    if (daysUntilThursday === 0 && now.getUTCHours() >= 12) daysUntilThursday = 7;
    next.setUTCDate(now.getUTCDate() + daysUntilThursday);
    next.setUTCHours(12, 0, 0, 0);

    const delay = next - now;
    if (spotlightTimer) clearTimeout(spotlightTimer);
    spotlightTimer = setTimeout(async () => {
        await postMemberSpotlight();
        scheduleSpotlight(); // re-schedule for next Thursday
    }, delay);
    console.log(`[BeastBot] Member Spotlight scheduled for ${next.toUTCString()}`);
}

// ── Counting game ─────────────────────────────────────────────────────────────

// Saves just the count to a dedicated Discord message — updated within 3s of every change.
// This is the source of truth on restart; far more reliable than waiting 60s for the main backup.
let _countingQuickTimer = null;
function scheduleCountingQuickSave() {
    if (_countingQuickTimer) return;
    _countingQuickTimer = setTimeout(() => {
        _countingQuickTimer = null;
        saveCountingQuick().catch(() => {});
    }, 3000);
}

async function saveCountingQuick() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return;
    const payload = JSON.stringify({
        savedAt: new Date().toISOString(),
        current: countingState.current,
        lastUserId: countingState.lastUserId || '',
        record: countingState.record,
        wallOfShame: countingState.wallOfShame,
    });
    const content = `🔢 counting-quick ${payload}`;
    try {
        const ch = await client.channels.fetch(BACKUP_CHANNEL_ID);
        if (_countingQuickMsgId) {
            try {
                const msg = await ch.messages.fetch(_countingQuickMsgId);
                await msg.edit({ content });
                return;
            } catch (_) { _countingQuickMsgId = null; }
        }
        const sent = await ch.send({ content });
        _countingQuickMsgId = sent.id;
        console.log(`[BeastBot] 🔢 Counting quick-save created (msgId=${sent.id})`);
    } catch (e) { console.error('[BeastBot] saveCountingQuick failed:', e.message); }
}

async function loadCountingQuick() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return null;
    try {
        const ch = await client.channels.fetch(BACKUP_CHANNEL_ID);
        const msgs = await ch.messages.fetch({ limit: 50 });
        let bestData = null, bestTime = 0, bestMsgId = null;
        for (const m of msgs.values()) {
            if (m.author.id !== client.user.id) continue;
            if (!m.content.startsWith('🔢 counting-quick ')) continue;
            try {
                const data = JSON.parse(m.content.slice('🔢 counting-quick '.length));
                const t = new Date(data.savedAt).getTime();
                if (t > bestTime) { bestTime = t; bestData = data; bestMsgId = m.id; }
            } catch { continue; }
        }
        if (bestData) {
            _countingQuickMsgId = bestMsgId;
            console.log(`[BeastBot] 🔢 Counting quick-save loaded: count=${bestData.current}, savedAt=${bestData.savedAt}`);
        }
        return bestData;
    } catch (e) { console.error('[BeastBot] loadCountingQuick failed:', e.message); return null; }
}

async function handleCountingMessage(message) {
    if (message.author.bot) return;

    const trimmed = message.content.trim();
    const num = parseInt(trimmed, 10);
    const isValidNumber = !isNaN(num) && String(num) === trimmed && num > 0;

    // Not a valid positive integer — delete silently
    if (!isValidNumber) {
        countingBotDeletedIds.add(message.id);
        await message.delete().catch(() => { countingBotDeletedIds.delete(message.id); });
        return;
    }

    // Same person sent twice in a row — delete and warn
    if (message.author.id === countingState.lastUserId) {
        countingBotDeletedIds.add(message.id);
        await message.delete().catch(() => { countingBotDeletedIds.delete(message.id); });
        const w = await message.channel.send(`<@${message.author.id}> You can't count twice in a row - wait for someone else!`);
        setTimeout(() => w.delete().catch(() => {}), 6000);
        return;
    }

    const expected = countingState.current + 1;

    // Wrong number — fail!
    if (num !== expected) {
        const ruinedAt = countingState.current;
        const isNewRecord = ruinedAt > countingState.record;
        if (isNewRecord) countingState.record = ruinedAt;

        // Update wall of shame: one entry per user, tracking their personal highest fail
        const existing = countingState.wallOfShame.find(e => e.userId === message.author.id);
        if (existing) {
            if (ruinedAt > existing.highest) existing.highest = ruinedAt;
        } else {
            countingState.wallOfShame.push({ userId: message.author.id, highest: ruinedAt });
        }
        countingState.wallOfShame.sort((a, b) => b.highest - a.highest);

        countingState.current = 0;
        countingState.lastUserId = null;

        await message.react('❌').catch(() => {});

        const shameList = countingState.wallOfShame
            .slice(0, 10)
            .map((e, i) => `${i + 1}. <@${e.userId}> — **${e.highest}**`)
            .join('\n');

        await message.channel.send({ embeds: [{
            color: 0xff4444,
            title: '💥 Counting Failed!',
            description: `<@${message.author.id}> sent **${num}** but the next number was **${expected}**.\nThe count resets to **0**. Type **1** to start again!`,
            fields: [
                { name: `🏆 Best Run${isNewRecord ? ' 🎉 New Record!' : ''}`, value: `**${countingState.record}**`, inline: true },
                { name: '💀 Ruined At', value: `**${ruinedAt}**`, inline: true },
                ...(shameList ? [{ name: '🪦 Wall of Shame', value: shameList }] : []),
            ],
            footer: { text: 'Type 1 to start a new round!' },
        }] });

        // Save immediately so the reset is persisted right now, not 60s later
        await saveCountingQuick();
        if (message.guild) checkMessageMilestone(message).catch(() => {});
        return;
    }

    // Correct number!
    countingState.current = num;
    countingState.lastUserId = message.author.id;
    if (num > countingState.record) countingState.record = num;
    scheduleCountingQuickSave();
    if (message.guild) checkMessageMilestone(message).catch(() => {});

    // Counting state is persisted via Discord backup every 60s — no per-count Firestore write

    if (num % 10 === 0) await message.react('🎉').catch(() => {});
}

// ── Member Milestones ─────────────────────────────────────────────────────────


// Direct Discord REST fetch with AbortController — actually cancels the HTTP request on timeout,
// unlike Promise.race which leaves the Discord.js queue request pending and blocking future calls.
async function discordRestFetch(path, timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const r = await fetch(`https://discord.com/api/v10${path}`, {
            headers: { Authorization: `Bot ${TOKEN}` },
            signal: controller.signal,
        });
        if (r.status === 429) {
            const wait = parseFloat(r.headers.get('retry-after') || '2');
            await new Promise(res => setTimeout(res, Math.min(wait * 1000 + 500, 15000)));
            return null;
        }
        if (!r.ok) return null;
        return await r.json();
    } catch { return null; }
    finally { clearTimeout(timer); }
}

// Full-replace save — used only by /scanreactions (authoritative, verified data)
async function saveReactionData(userId, rMap, eMap, edMap) {
    // emojiTally + reactionEmojiDays stored as JSON strings to avoid Firestore field name
    // restrictions on emoji chars and custom emoji format <:name:id>
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/messageCounts/${userId}?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=reactionDays&updateMask.fieldPaths=emojiTally&updateMask.fieldPaths=reactionEmojiDays`;
    const dayFields = {};
    for (const [k, v] of rMap.entries()) dayFields[k] = { integerValue: String(v) };
    const emojiObj = {};
    for (const [k, v] of eMap.entries()) emojiObj[k] = v;
    const emojiDaysObj = {};
    if (edMap) {
        for (const [day, dayMap] of edMap.entries()) {
            const dayObj = {};
            for (const [k, v] of dayMap.entries()) dayObj[k] = v;
            emojiDaysObj[day] = dayObj;
        }
    }
    try {
        const res = await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: {
                reactionDays:      { mapValue: { fields: dayFields } },
                emojiTally:        { stringValue: JSON.stringify(emojiObj) },
                reactionEmojiDays: { stringValue: JSON.stringify(emojiDaysObj) },
            }}),
        });
        if (!res.ok) console.error(`[BeastBot] saveReactionData failed for ${userId}: ${res.status} ${await res.text()}`);
    } catch (e) { console.error('[BeastBot] saveReactionData error:', e.message); }
}

// Schedule a debounced flush of a user's reaction session delta to Firestore
// ── Logging helpers ───────────────────────────────────────────────────────────

const LOG_COLORS = {
    join:   0x22c55e,
    leave:  0xef4444,
    ban:    0xef4444,
    kick:   0xf97316,
    warn:   0xf59e0b,
    mute:   0xf59e0b,
    edit:   0x3b82f6,
    delete: 0xef4444,
    role:   0xf59e0b,
    nick:   0xa855f7,
    server: 0xa855f7,
    info:   0x3b82f6,
};

function buildLogEmbed({ color, user, description, fields = [], footerExtra = '' }) {
    const avatarUrl = user?.displayAvatarURL?.({ size: 128, extension: 'png' }) || null;
    return {
        color,
        author: user ? { name: user.username ?? user.tag ?? 'Unknown', icon_url: avatarUrl } : undefined,
        description,
        fields,
        thumbnail: avatarUrl ? { url: avatarUrl } : undefined,
        timestamp: new Date().toISOString(),
        footer: user ? { text: `ID: ${user.id}${footerExtra ? ` • ${footerExtra}` : ''}` } : undefined,
    };
}

async function sendLog(guild, embed) {
    try {
        const ch = await client.channels.fetch(LOG_CHANNEL_ID);
        await ch.send({ embeds: [embed] });
    } catch (_) {}
}

async function getAuditEntry(guild, type, targetId = null, maxAgeMs = 5000) {
    try {
        const logs = await guild.fetchAuditLogs({ type, limit: 5 });
        return logs.entries.find(e => {
            if (Date.now() - e.createdTimestamp > maxAgeMs) return false;
            if (targetId && e.target?.id !== targetId) return false;
            return true;
        }) || null;
    } catch { return null; }
}

// ── Moderation helpers ────────────────────────────────────────────────────────

function isModerator(interaction) {
    return interaction.user.id === OWNER_DISCORD_ID ||
           interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
}

function parseDuration(str) {
    const match = str?.match(/^(\d+)(s|m|h|d|w)$/i);
    if (!match) return null;
    const n = parseInt(match[1]);
    const units = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };
    return n * (units[match[2].toLowerCase()] || 0);
}

function formatDuration(ms) {
    if (ms < 60000) return `${Math.round(ms / 1000)}s`;
    if (ms < 3600000) return `${Math.round(ms / 60000)}m`;
    if (ms < 86400000) return `${Math.round(ms / 3600000)}h`;
    if (ms < 604800000) return `${Math.round(ms / 86400000)}d`;
    return `${Math.round(ms / 604800000)}w`;
}

// ── Reporting ──────────────────────────────────────────────────────────────
// Shared by /report and the "Report Message" context-menu modal. Posts to the mod channel
// only — never copies attachments, and the reporter's own reply is always ephemeral.
const REPORT_CATEGORY_LABELS = {
    harassment: 'Harassment or bullying',
    spam:       'Spam or scam',
    dm:         'Unwanted or inappropriate DM',
    other:      'Other',
};

async function submitReport({ interaction, reporterId, targetId, targetTag, category, explanation, messageLink }) {
    const guild = interaction.guild;
    const modCh = MOD_CHANNEL_ID ? await client.channels.fetch(MOD_CHANNEL_ID).catch(() => null) : null;
    if (modCh) {
        await modCh.send({
            embeds: [{
                color: 0xF59E0B,
                title: '📮 New Report',
                fields: [
                    { name: 'Reported member', value: `<@${targetId}> (${targetTag})`, inline: true },
                    { name: 'Category', value: REPORT_CATEGORY_LABELS[category] || category, inline: true },
                    { name: 'Reporter', value: `<@${reporterId}>`, inline: true },
                    { name: 'Explanation', value: explanation.slice(0, 1000) },
                    ...(messageLink ? [{ name: 'Relevant message', value: messageLink }] : []),
                ],
                timestamp: new Date().toISOString(),
                footer: { text: 'Visible only to staff. No attachments were copied.' },
            }],
        }).catch(() => {});
    }
    if (guild) {
        await sendLog(guild, buildLogEmbed({
            color: 0xF59E0B, user: interaction.user,
            description: `📮 <@${reporterId}> filed a **report** about <@${targetId}> (${REPORT_CATEGORY_LABELS[category] || category})`,
        })).catch(() => {});
    }

    let followUp = `✅ Your report was sent privately to staff. Only you and the mod team can see it.`;
    if (category === 'dm') {
        followUp += `\n\n**For unwanted DMs:** block the sender in Discord, and use Discord's own **Report** action directly on the DM — the bot can't see or act on DMs between other members.`;
    }
    followUp += `\n\nTip: run \`/privacy-tips\` any time to see how to stop non-friends from DMing you on this server.`;
    await interaction.editReply(followUp);
}

// ── Infraction Firestore ──────────────────────────────────────────────────────

async function loadInfractions() {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/infractions?key=${FIREBASE_API_KEY}&pageSize=500`;
    try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        for (const doc of (data.documents || [])) {
            const userId = doc.name.split('/').pop();
            try {
                const list = JSON.parse(doc.fields?.list?.stringValue || '[]');
                if (list.length > 0) infractions.set(userId, list);
            } catch (_) {}
        }
        console.log(`[BeastBot] Infractions loaded — ${infractions.size} users`);
    } catch (e) { console.error('[BeastBot] loadInfractions error:', e.message); }
}

async function saveInfractions(userId) {
    const list = infractions.get(userId) || [];
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/infractions/${userId}?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=list`;
    try {
        await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { list: { stringValue: JSON.stringify(list) } } }),
        });
    } catch (e) { console.error('[BeastBot] saveInfractions error:', e.message); }
}

function addInfraction(userId, type, reason, modId) {
    const list = infractions.get(userId) || [];
    list.push({ type, reason: reason || 'No reason provided', modId, timestamp: Date.now() });
    infractions.set(userId, list);
    saveInfractions(userId);
}

function getUserInfractions(userId) {
    return infractions.get(userId) || [];
}

async function clearUserInfractions(userId) {
    infractions.set(userId, []);
    await saveInfractions(userId);
}

async function clearAllInfractions() {
    const ids = [...infractions.keys()];
    infractions.clear();
    await Promise.allSettled(ids.map(id => saveInfractions(id)));
}

// ── Temp Ban Firestore ────────────────────────────────────────────────────────

async function saveTempBans() {
    const list = [...tempBans.entries()].map(([uid, d]) => ({ userId: uid, ...d }));
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/tempBans?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=list`;
    try {
        await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { list: { stringValue: JSON.stringify(list) } } }),
        });
    } catch (e) { console.error('[BeastBot] saveTempBans error:', e.message); }
}

function scheduleTempBan(guild, userId, expiresAt) {
    const delay = expiresAt - Date.now();
    if (delay <= 0) {
        guild.bans.remove(userId, 'Temp ban expired').catch(() => {});
        tempBans.delete(userId);
        saveTempBans();
        return;
    }
    // Re-schedule in 24h chunks if longer than that
    const fireIn = Math.min(delay, 24 * 60 * 60 * 1000);
    setTimeout(async () => {
        if (!tempBans.has(userId)) return;
        if (Date.now() >= expiresAt) {
            await guild.bans.remove(userId, 'Temp ban expired').catch(() => {});
            tempBans.delete(userId);
            await saveTempBans();
        } else {
            scheduleTempBan(guild, userId, expiresAt);
        }
    }, fireIn);
}

async function loadTempBans() {
    const data = await firestoreGet('botConfig', 'tempBans');
    if (!data?.list) return;
    try {
        const list = JSON.parse(data.list);
        for (const entry of list) {
            if (entry.expiresAt > Date.now()) {
                tempBans.set(entry.userId, { guildId: entry.guildId, expiresAt: entry.expiresAt, reason: entry.reason });
            }
        }
        console.log(`[BeastBot] Temp bans loaded — ${tempBans.size} active`);
        // Re-schedule all active temp bans
        if (tempBans.size > 0) {
            const guild = client.guilds.cache.first();
            if (guild) {
                for (const [uid, d] of tempBans) scheduleTempBan(guild, uid, d.expiresAt);
            }
        }
    } catch (e) { console.error('[BeastBot] loadTempBans error:', e.message); }
}

// ── Security Cases Firestore (single aggregate doc — mirrors tempBans) ───────
// Written immediately on every mutation (never batched into the 60s cycle) so a case
// can't be lost to a mistimed restart, and a timeout's own expiry never erases it.

function rebuildRestrictedMembers() {
    restrictedMembers.clear();
    for (const [id, c] of securityCases) {
        if (c.status === 'restricted') restrictedMembers.set(c.userId, id);
    }
}

async function saveSecurityCases() {
    // Guard against overwriting Firestore with an incomplete list if a restriction fires
    // before the startup load (loadSecurityCases) has finished populating securityCases.
    if (!_securityCasesLoaded) return;
    const list = [...securityCases.values()];
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/securityCases?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=list`;
    try {
        await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { list: { stringValue: JSON.stringify(list) } } }),
        });
    } catch (e) { console.error('[BeastBot] saveSecurityCases error:', e.message); }
}

async function loadSecurityCases() {
    const data = await firestoreGet('botConfig', 'securityCases');
    securityCases.clear();
    if (data?.list) {
        try {
            const list = JSON.parse(data.list);
            for (const c of list) securityCases.set(c.id, c);
        } catch (e) { console.error('[BeastBot] loadSecurityCases parse error:', e.message); }
    }
    rebuildRestrictedMembers();
    _securityCasesLoaded = true;
    console.log(`[BeastBot] Security cases loaded — ${securityCases.size} total, ${restrictedMembers.size} currently restricted`);
}

function makeCaseId() {
    return `case${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
}

// ── Security Config Firestore (tunable thresholds — live-editable via /security config) ──

async function saveSecurityConfig() {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/securityConfig?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=data`;
    try {
        await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { data: { stringValue: JSON.stringify(securityConfig) } } }),
        });
    } catch (e) { console.error('[BeastBot] saveSecurityConfig error:', e.message); }
}

async function loadSecurityConfig() {
    const data = await firestoreGet('botConfig', 'securityConfig');
    if (data?.data) {
        try {
            const parsed = JSON.parse(data.data);
            securityConfig = { ...securityConfig, ...parsed };
        } catch (e) { console.error('[BeastBot] loadSecurityConfig parse error:', e.message); }
    }
    console.log(`[BeastBot] Security config loaded — xpThreshold=${securityConfig.xpThreshold} minHours=${securityConfig.minHours} minDays=${securityConfig.minDays} mediaChannels=${securityConfig.mediaChannelIds.length}`);
}

// ── Lockdown state Firestore (survives restarts mid-incident) ────────────────

async function saveLockdownState() {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/securityLockdown?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=data`;
    try {
        await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { data: { stringValue: JSON.stringify(lockdownState) } } }),
        });
    } catch (e) { console.error('[BeastBot] saveLockdownState error:', e.message); }
}

async function loadLockdownState() {
    const data = await firestoreGet('botConfig', 'securityLockdown');
    if (data?.data) {
        try {
            const parsed = JSON.parse(data.data);
            lockdownState = { ...lockdownState, ...parsed };
        } catch (e) { console.error('[BeastBot] loadLockdownState parse error:', e.message); }
    }
    if (lockdownState.active) console.log(`[BeastBot] ⚠️ Lockdown was active before restart — ${lockdownState.channelIds.length} channel(s), reason: ${lockdownState.reason}`);
}

async function saveMessageDays(userId, daysMap) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/messageCounts/${userId}?key=${FIREBASE_API_KEY}&updateMask.fieldPaths=days`;
    const dayFields = {};
    for (const [k, v] of daysMap.entries()) dayFields[k] = { integerValue: String(v) };
    try {
        const res = await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { days: { mapValue: { fields: dayFields } } } }),
        });
        if (!res.ok) console.error(`[BeastBot] saveMessageDays failed for ${userId}: ${res.status} ${await res.text()}`);
    } catch (e) { console.error('[BeastBot] saveMessageDays error:', e.message); }
}

// Saves a full snapshot of all message day data to botConfig/messageBackup.
// On startup this backup is merged with live Firestore data — whichever is higher wins.
// This survives collection deletes, crashes, and restarts.
async function saveVoiceMinutes(userId, data) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/voiceMinutes/${userId}?key=${FIREBASE_API_KEY}`;
    const dayFields = {};
    for (const [k, v] of Object.entries(data.days)) dayFields[k] = { integerValue: String(v) };
    try {
        const res = await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fields: {
                    total: { integerValue: String(data.total) },
                    days:  { mapValue: { fields: dayFields } },
                },
            }),
        });
        if (!res.ok) console.error(`[BeastBot] saveVoiceMinutes FAILED for ${userId}: ${res.status} ${await res.text()}`);
    } catch (e) { console.error('[BeastBot] saveVoiceMinutes error:', e.message); }
}

async function saveRankAchievements(userId, ach) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/rankAchievements/${userId}?key=${FIREBASE_API_KEY}`;
    try {
        const res = await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: {
                highestRankIdx:    { integerValue: String(ach.highestRankIdx) },
                apexCount:         { integerValue: String(ach.apexCount) },
                hitApexThisMonth:  { booleanValue: !!ach.hitApexThisMonth },
            }}),
        });
        if (!res.ok) console.error(`[BeastBot] saveRankAchievements ${userId} → ${res.status} ${await res.text()}`);
    } catch (e) { console.error('[BeastBot] saveRankAchievements error:', e.message); }
}

function todayStr() {
    return new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
}

// ── Discord-channel backup (primary) + once-daily Firestore backup ─────────────

function buildFullBackup() {
    // Credit active sessions so current voice time is included
    for (const [uid] of voiceStartTimes) creditVoiceTime(uid);

    const vm = {};
    for (const [uid, d] of voiceMinutes) {
        if (d.total > 0) vm[uid] = { total: d.total, days: Object.fromEntries(d.days) };
    }
    const md = {};
    for (const [uid, dMap] of messageDays) {
        const obj = {};
        for (const [day, count] of dMap) if (count > 0) obj[day] = count;
        if (Object.keys(obj).length) md[uid] = obj;
    }
    const mc = {};
    for (const [uid, count] of messageCounts) if (count > 0) mc[uid] = count;
    const ra = {};
    for (const [uid, ach] of rankAchievements) {
        if (ach.highestRankIdx > 0 || ach.apexCount > 0 || ach.hitApexThisMonth) ra[uid] = { highestRankIdx: ach.highestRankIdx, apexCount: ach.apexCount, hitApexThisMonth: !!ach.hitApexThisMonth };
    }
    const rx = {};
    for (const [uid, rMap] of reactionDays) {
        if (rMap.size > 0) {
            const eMap  = emojiTally.get(uid)        || new Map();
            const edMap = reactionEmojiDays.get(uid) || new Map();
            const emojiObj = {};
            for (const [k, v] of eMap) emojiObj[k] = v;
            const emojiDaysObj = {};
            for (const [day, dayMap] of edMap) {
                const dayObj = {};
                for (const [k, v] of dayMap) dayObj[k] = v;
                emojiDaysObj[day] = dayObj;
            }
            rx[uid] = { days: Object.fromEntries(rMap), emojiTally: emojiObj, emojiDays: emojiDaysObj };
        }
    }
    const vb = {};
    for (const [uid, d] of voiceBonusXp) {
        if (d.total > 0) vb[uid] = { total: d.total, days: Object.fromEntries(d.days) };
    }
    const ai = {};
    for (const [uid, hist] of conversationHistory) {
        if (hist.length > 0) ai[uid] = hist.slice(-20);
    }
    const afk = {};
    for (const [uid, d] of afkUsers) afk[uid] = { reason: d.reason, originalNickname: d.originalNickname, timestamp: d.timestamp };

    const quarantine = {};
    for (const [uid, d] of quarantinedUsers) quarantine[uid] = { timestamp: d.timestamp, guildId: d.guildId, reason: d.reason, responded: d.responded, roles: d.roles || [] };

    const qd = {};
    for (const [uid, days] of qualifyingDays) if (days.size > 0) qd[uid] = [...days];
    const mu = {};
    for (const [uid, unlocked] of mediaUnlocked) if (unlocked) mu[uid] = true;
    const xmd = {};
    for (const [uid, dMap] of xpMessageDays) {
        const obj = {};
        for (const [day, cnt] of dMap) if (cnt > 0) obj[day] = cnt;
        if (Object.keys(obj).length) xmd[uid] = obj;
    }
    const nsfwV = {};
    for (const [uid, hits] of nsfwViolations) if (hits.length > 0) nsfwV[uid] = hits;

    return {
        savedAt: new Date().toISOString(),
        voiceMinutes: vm,
        messageDays: md,
        messageCounts: mc,
        rankAchievements: ra,
        reactions: rx,
        voiceBonusXp: vb,
        counting: {
            current: countingState.current || 0,
            record: countingState.record || 0,
            lastUserId: countingState.lastUserId || '',
            wallOfShame: countingState.wallOfShame || [],
        },
        aiHistory: ai,
        afk,
        reactionRoles: (() => {
            const rr = {};
            for (const [pid, panel] of reactionRoles) rr[pid] = panel;
            return rr;
        })(),
        quarantine,
        unscrambleScores: (() => {
            const us = {};
            for (const [uid, score] of unscrambleScores) if (score > 0) us[uid] = score;
            return us;
        })(),
        unscrambleExpertScores: (() => {
            const us = {};
            for (const [uid, score] of unscrambleExpertScores) if (score > 0) us[uid] = score;
            return us;
        })(),
        unscrambleWeekly: (() => {
            const reg = {}, exp = {};
            for (const [uid, s] of unscrambleWeeklyScores) reg[uid] = s;
            for (const [uid, s] of unscrambleExpertWeeklyScores) exp[uid] = s;
            return { weekKey: _unscrambleWeekKey, regular: reg, expert: exp, roleHolderId: unscramblerOfWeekId ?? null };
        })(),
        bumpData: (() => {
            const weekKey = getISOWeekKey();
            const weeks = {}, allTime = {};
            for (const [uid, d] of bumpCounts) {
                if (d.weeks[weekKey]) weeks[uid] = d.weeks[weekKey];
                if (d.allTime) allTime[uid] = d.allTime;
            }
            return { weekKey, weekCounts: weeks, allTimeCounts: allTime, kingUserId: bumpKingUserId ?? null };
        })(),
        qualifyingDays: qd,
        mediaUnlocked:  mu,
        xpMessageDays:  xmd,
        nsfwViolations: nsfwV,
        voiceStreaks:   serializeStreaks(),
    };
}

async function saveDiscordBackup() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return;
    try {
        const data = buildFullBackup();
        const buf  = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
        const file = new AttachmentBuilder(buf, { name: 'beast-bot-backup.json' });
        const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
        if (_discordBackupMsgId) {
            try {
                const msg = await ch.messages.fetch(_discordBackupMsgId);
                await msg.edit({ content: `💾 \`${data.savedAt}\` — ${Object.keys(data.voiceMinutes).length} users`, files: [file], attachments: [] });
                return;
            } catch (_) { _discordBackupMsgId = null; }
        }
        const sent = await ch.send({ content: `💾 \`${data.savedAt}\` — ${Object.keys(data.voiceMinutes).length} users`, files: [file] });
        _discordBackupMsgId = sent.id;
        console.log('[BeastBot] 💾 Discord backup saved');
    } catch (e) {
        console.error('[BeastBot] Discord backup failed:', e.message);
    }
}

async function loadFromDiscordBackup() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return null;
    try {
        const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
        const msgs = await ch.messages.fetch({ limit: 10 });
        // Find the bot's live backup message with the latest savedAt timestamp
        let bestData = null, bestTime = 0, bestMsgId = null;
        for (const m of msgs.values()) {
            if (m.author.id !== client.user.id) continue;
            const att = m.attachments.find(a => a.name === 'beast-bot-backup.json');
            if (!att) continue;
            try {
                const res = await fetch(att.url);
                if (!res.ok) continue;
                const data = await res.json();
                const t = new Date(data.savedAt).getTime();
                if (t > bestTime) { bestTime = t; bestData = data; bestMsgId = m.id; }
            } catch { continue; }
        }
        if (bestData) {
            _discordBackupMsgId = bestMsgId;
            console.log(`[BeastBot] 📥 Loaded Discord live backup from ${bestData.savedAt}`);
            return bestData;
        }
        return null;
    } catch (e) {
        console.error('[BeastBot] Failed to load Discord backup:', e.message);
        return null;
    }
}

// ── Daily Snapshots ──────────────────────────────────────────────────────────
let _lastDailySnapshotDate = '';

async function saveDailySnapshot() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return;
    const dateStr = todayStr();
    if (_lastDailySnapshotDate === dateStr) return;
    _lastDailySnapshotDate = dateStr;
    try {
        const data = buildFullBackup();
        const buf  = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
        const file = new AttachmentBuilder(buf, { name: `daily-${dateStr}.json` });
        const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
        await ch.send({ content: `📅 Daily Snapshot — ${dateStr}`, files: [file] });
        console.log(`[BeastBot] 📅 Daily snapshot saved for ${dateStr}`);
    } catch (e) {
        console.error('[BeastBot] Daily snapshot failed:', e.message);
        _lastDailySnapshotDate = ''; // retry next cycle
    }
}

async function loadLatestDailySnapshot() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return null;
    try {
        const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
        const msgs = await ch.messages.fetch({ limit: 50 });
        let bestData = null, bestDate = '';
        for (const m of msgs.values()) {
            if (m.author.id !== client.user.id) continue;
            for (const att of m.attachments.values()) {
                const match = att.name.match(/^daily-(\d{4}-\d{2}-\d{2})\.json$/);
                if (!match) continue;
                if (match[1] <= bestDate) continue;
                try {
                    const res = await fetch(att.url);
                    if (!res.ok) continue;
                    const data = await res.json();
                    bestData = data;
                    bestDate = match[1];
                } catch { continue; }
            }
        }
        if (bestData) {
            console.log(`[BeastBot] 📥 Loaded daily snapshot from ${bestDate}`);
        }
        return bestData;
    } catch (e) {
        console.error('[BeastBot] Failed to load daily snapshot:', e.message);
        return null;
    }
}

async function cleanupOldSnapshots() {
    if (!BACKUP_CHANNEL_ID || !client.isReady()) return;
    try {
        const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
        const msgs = await ch.messages.fetch({ limit: 100 });
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 14);
        let deleted = 0;
        for (const m of msgs.values()) {
            if (m.author.id !== client.user.id) continue;
            if (!m.content.startsWith('📅 Daily Snapshot') && !m.content.startsWith('📅 WIPE')) continue;
            if (new Date(m.createdTimestamp) < cutoff) {
                await m.delete().catch(() => {});
                deleted++;
            }
        }
        if (deleted > 0) console.log(`[BeastBot] 🗑️ Cleaned up ${deleted} old daily snapshots`);
    } catch (e) {
        console.error('[BeastBot] Snapshot cleanup failed:', e.message);
    }
}

// ── Firestore disaster recovery (Tier 3) ─────────────────────────────────────

async function loadFromFirestoreBackup() {
    try {
        const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/botConfig/fullBackup?key=${FIREBASE_API_KEY}`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const doc = await res.json();
        const raw = doc?.fields?.data?.stringValue;
        if (!raw) return null;
        const data = JSON.parse(raw);
        console.log(`[BeastBot] 📥 Loaded Firestore fullBackup from ${data.savedAt || 'unknown'}`);
        return data;
    } catch (e) {
        console.error('[BeastBot] Failed to load Firestore backup:', e.message);
        return null;
    }
}

// ── Unified state loader (3-tier fallback) ───────────────────────────────────

async function loadState() {
    // Tier 1: Discord live backup (most recent, ~60s old)
    let data = await loadFromDiscordBackup();
    if (data) { applyBackupToMemory(data); }
    else {
        // Tier 2: Latest daily snapshot (up to 24h old)
        data = await loadLatestDailySnapshot();
        if (data) { applyBackupToMemory(data); }
        else {
            // Tier 3: Firestore fullBackup doc (disaster recovery)
            data = await loadFromFirestoreBackup();
            if (data) { applyBackupToMemory(data); }
            else {
                console.log('[BeastBot] ⚠️ No backup found — starting fresh');
            }
        }
    }

    // Always load counting quick-save and override if it's newer — this is updated every 3s
    // so it's far more current than the 60s main backup, giving 100% accurate count on restart
    const qData = await loadCountingQuick();
    if (qData) {
        const qTime = new Date(qData.savedAt).getTime();
        const bTime = data ? new Date(data.savedAt || 0).getTime() : 0;
        if (qTime >= bTime) {
            countingState.current    = qData.current || 0;
            countingState.lastUserId = qData.lastUserId || null;
            countingState.record     = qData.record || 0;
            if (Array.isArray(qData.wallOfShame)) {
                if (qData.wallOfShame.length === 0 || typeof qData.wallOfShame[0] === 'object') {
                    countingState.wallOfShame = qData.wallOfShame;
                } else {
                    countingState.wallOfShame = qData.wallOfShame.map(uid => ({ userId: uid, highest: 0 }));
                }
            }
            countingState._loaded    = true;
            console.log(`[BeastBot] 🔢 Counting overridden from quick-save: count=${countingState.current}`);
        }
    }

    return data ? 'discord-live' : 'fresh';
}

let _loadedBackupMeta = { voiceStreaks: null, savedAt: null }; // handed to initStreaks() after loadState()

// Applies a backup snapshot to in-memory maps (SET — overwrites, backup IS the source of truth)
function applyBackupToMemory(data) {
    if (!data) return;

    // Clear all maps first — backup is the complete state
    voiceMinutes.clear();
    messageDays.clear();
    messageCounts.clear();
    rankAchievements.clear();
    reactionDays.clear();
    emojiTally.clear();
    reactionEmojiDays.clear();
    voiceBonusXp.clear();
    conversationHistory.clear();

    // voiceMinutes
    for (const [uid, snap] of Object.entries(data.voiceMinutes || {})) {
        const days = new Map();
        for (const [day, mins] of Object.entries(snap.days || {})) days.set(day, mins);
        voiceMinutes.set(uid, { total: snap.total || 0, days });
    }
    // messageDays + messageCounts (counts derived from days)
    for (const [uid, days] of Object.entries(data.messageDays || {})) {
        const dMap = new Map();
        let total = 0;
        for (const [day, count] of Object.entries(days)) { dMap.set(day, count); total += count; }
        messageDays.set(uid, dMap);
        messageCounts.set(uid, total);
    }
    // Also apply explicit messageCounts if present (for users with counts but no day breakdown)
    for (const [uid, count] of Object.entries(data.messageCounts || {})) {
        if (!messageCounts.has(uid) || count > messageCounts.get(uid)) messageCounts.set(uid, count);
    }
    // rankAchievements
    for (const [uid, ach] of Object.entries(data.rankAchievements || {})) {
        rankAchievements.set(uid, {
            highestRankIdx:   ach.highestRankIdx || 0,
            apexCount:        ach.apexCount || 0,
            hitApexThisMonth: !!ach.hitApexThisMonth,
        });
    }
    // reactions (days + emojiTally + emojiDays)
    for (const [uid, snap] of Object.entries(data.reactions || {})) {
        const rMap = new Map();
        for (const [day, count] of Object.entries(snap.days || {})) rMap.set(day, count);
        reactionDays.set(uid, rMap);
        if (snap.emojiTally) {
            const eMap = new Map();
            for (const [k, v] of Object.entries(snap.emojiTally)) eMap.set(k, v);
            emojiTally.set(uid, eMap);
        }
        if (snap.emojiDays) {
            const edMap = new Map();
            for (const [day, dayObj] of Object.entries(snap.emojiDays)) {
                const dayMap = new Map();
                for (const [k, v] of Object.entries(dayObj)) dayMap.set(k, v);
                edMap.set(day, dayMap);
            }
            reactionEmojiDays.set(uid, edMap);
        }
    }
    // voiceBonusXp
    for (const [uid, snap] of Object.entries(data.voiceBonusXp || {})) {
        const days = new Map();
        for (const [day, mins] of Object.entries(snap.days || {})) days.set(day, mins);
        voiceBonusXp.set(uid, { total: snap.total || 0, days });
    }
    // counting
    if (data.counting) {
        countingState.current    = data.counting.current || 0;
        countingState.lastUserId = data.counting.lastUserId || null;
        countingState.record     = data.counting.record || 0;
        if (Array.isArray(data.counting.wallOfShame)) {
            // Already new format ({ userId, highest }) or plain userId strings (intermediate migration)
            if (data.counting.wallOfShame.length === 0 || typeof data.counting.wallOfShame[0] === 'object') {
                countingState.wallOfShame = data.counting.wallOfShame;
            } else {
                // Intermediate format: plain userId strings with no highest — set highest=0
                countingState.wallOfShame = data.counting.wallOfShame.map(uid => ({ userId: uid, highest: 0 }));
            }
        } else if (Array.isArray(data.counting.ruinedBy)) {
            // Old format: [{ userId, count, at }] with multiple entries per user
            const map = new Map();
            for (const r of data.counting.ruinedBy) {
                const cur = map.get(r.userId) || 0;
                if ((r.count || 0) > cur) map.set(r.userId, r.count || 0);
            }
            countingState.wallOfShame = [...map.entries()]
                .map(([userId, highest]) => ({ userId, highest }))
                .sort((a, b) => b.highest - a.highest);
        }
        countingState._loaded    = true;
    }
    // AI history
    for (const [uid, hist] of Object.entries(data.aiHistory || {})) {
        conversationHistory.set(uid, hist);
    }
    // AFK state
    afkUsers.clear();
    for (const [uid, d] of Object.entries(data.afk || {})) {
        afkUsers.set(uid, { reason: d.reason, originalNickname: d.originalNickname, timestamp: d.timestamp });
    }
    // Reaction roles
    reactionRoles.clear();
    for (const [pid, panel] of Object.entries(data.reactionRoles || {})) {
        reactionRoles.set(pid, panel);
    }
    // Voice streaks are restored by initStreaks() (it also compares against its Firestore mirror)
    _loadedBackupMeta = { voiceStreaks: data.voiceStreaks ?? null, savedAt: data.savedAt ?? null };
    // Quarantine state — only restore pending (not yet responded) entries
    quarantinedUsers.clear();
    for (const [uid, d] of Object.entries(data.quarantine || {})) {
        if (!d.responded) quarantinedUsers.set(uid, { timestamp: d.timestamp, guildId: d.guildId, reason: d.reason, responded: false, roles: d.roles || [] });
    }
    // Media-unlock progress (qualifying days + granted flag) — eventual durability is fine here,
    // same tier as XP itself. Restriction state is NOT here — see loadSecurityCases (durable, immediate).
    qualifyingDays.clear();
    for (const [uid, days] of Object.entries(data.qualifyingDays || {})) {
        if (Array.isArray(days) && days.length) qualifyingDays.set(uid, new Set(days));
    }
    mediaUnlocked.clear();
    for (const [uid, unlocked] of Object.entries(data.mediaUnlocked || {})) {
        if (unlocked) mediaUnlocked.set(uid, true);
    }
    // XP-eligible message days (rate-limited/deduped) — separate from the raw messageDays restored
    // above via the normal Object.entries(data.messageDays) block, unaffected by this change.
    xpMessageDays.clear();
    for (const [uid, days] of Object.entries(data.xpMessageDays || {})) {
        const dMap = new Map();
        for (const [day, cnt] of Object.entries(days)) dMap.set(day, cnt);
        if (dMap.size) xpMessageDays.set(uid, dMap);
    }
    // NSFW violation history (rolling window, for repeat-offense escalation)
    nsfwViolations.clear();
    for (const [uid, hits] of Object.entries(data.nsfwViolations || {})) {
        if (Array.isArray(hits) && hits.length) nsfwViolations.set(uid, hits);
    }
    // Unscramble all-time scores
    unscrambleScores.clear();
    for (const [uid, score] of Object.entries(data.unscrambleScores || {})) {
        const n = Number(score);
        if (n > 0) unscrambleScores.set(uid, n);
    }
    if (unscrambleScores.size > 0) _unscrambleLoaded = true;

    // Unscramble expert all-time scores
    unscrambleExpertScores.clear();
    for (const [uid, score] of Object.entries(data.unscrambleExpertScores || {})) {
        const n = Number(score);
        if (n > 0) unscrambleExpertScores.set(uid, n);
    }
    if (unscrambleExpertScores.size > 0) _unscrambleExpertLoaded = true;

    // Unscramble weekly scores
    const uw = data.unscrambleWeekly || {};
    const currentWeekNow = getISOWeekKey();
    if (uw.weekKey && uw.weekKey === currentWeekNow) {
        unscrambleWeeklyScores.clear();
        for (const [uid, s] of Object.entries(uw.regular || {})) unscrambleWeeklyScores.set(uid, Number(s));
        unscrambleExpertWeeklyScores.clear();
        for (const [uid, s] of Object.entries(uw.expert || {})) unscrambleExpertWeeklyScores.set(uid, Number(s));
        unscramblerOfWeekId = uw.roleHolderId || null;
    }
    _unscrambleWeekKey = uw.weekKey || null;

    // Bump counts
    const bd = data.bumpData;
    if (bd && bd.weekKey) {
        const weekKey = getISOWeekKey();
        const activeWeek = bd.weekKey === weekKey ? (bd.weekCounts || {}) : {};
        const allUsers = new Set([...Object.keys(activeWeek), ...Object.keys(bd.allTimeCounts || {})]);
        for (const uid of allUsers) {
            const existing = bumpCounts.get(uid) || { weeks: {}, allTime: 0 };
            if (activeWeek[uid]) existing.weeks[weekKey] = Number(activeWeek[uid]);
            if (bd.allTimeCounts?.[uid]) existing.allTime = Number(bd.allTimeCounts[uid]);
            bumpCounts.set(uid, existing);
        }
        if (!bumpKingUserId && bd.kingUserId) bumpKingUserId = bd.kingUserId;
    }

    const voiceTotal = [...voiceMinutes.values()].reduce((s, v) => s + v.total, 0);
    console.log(`[BeastBot] ✅ State loaded: ${voiceMinutes.size} voice, ${messageDays.size} msg, ${rankAchievements.size} rank, ${reactionDays.size} reaction users (${voiceTotal} total voice mins), ${afkUsers.size} AFK, ${quarantinedUsers.size} quarantined`);
}

// Once-per-day Firestore write — writes all collections (not just backups)
async function saveFirestoreDaily() {
    const today = todayStr();
    if (_lastDailyFirestoreDate === today) return;
    _lastDailyFirestoreDate = today;
    console.log('[BeastBot] 📅 Daily Firestore mirror starting...');
    const promises = [];
    // Per-user collections (for admin dashboard reads)
    for (const [uid, data] of voiceMinutes) {
        if (data.total > 0) promises.push(saveVoiceMinutes(uid, { total: data.total, days: Object.fromEntries(data.days) }));
    }
    for (const [uid, ach] of rankAchievements) promises.push(saveRankAchievements(uid, ach));
    for (const [uid, dMap] of messageDays) promises.push(saveMessageDays(uid, dMap));
    // counting is persisted via quick-save on every change — no Firestore write needed here
    // Full backup doc (disaster recovery — Tier 3 fallback)
    const backup = buildFullBackup();
    promises.push(firestoreSet('botConfig', 'fullBackup', {
        data: JSON.stringify(backup),
        savedAt: backup.savedAt,
    }));
    await Promise.allSettled(promises);
    console.log(`[BeastBot] 📅 Daily Firestore mirror done (${promises.length} writes)`);
}

// Update voiceMinutes in-memory for an active session (idempotent — safe to call every minute)
// Returns the updated data object, or null if no active session
function creditVoiceTime(uid) {
    const session = voiceStartTimes.get(uid);
    if (!session) return null;
    const now = Date.now();
    const elapsed = Math.floor((now - session.startMs) / 60000);

    let data = voiceMinutes.get(uid) || { total: 0, days: new Map() };
    data.total = session.baseTotal + elapsed;

    // Restore pre-session per-day state, then split session minutes across calendar days.
    // This ensures overnight sessions credit the correct day — not all to today.
    data.days = new Map(session.baseDays);
    let cursor = session.startMs;
    while (cursor < now) {
        const dayStr = new Date(cursor).toISOString().slice(0, 10);
        const dayEndMs = new Date(dayStr + 'T00:00:00.000Z').getTime() + 86400000;
        const segEnd = Math.min(dayEndMs, now);
        const segMins = Math.floor((segEnd - cursor) / 60000);
        if (segMins > 0) data.days.set(dayStr, (data.days.get(dayStr) || 0) + segMins);
        cursor = dayEndMs;
    }

    voiceMinutes.set(uid, data);
    return data;
}

// Returns the most-used emoji key for a given userId and period by aggregating reactionEmojiDays
function getTopEmojiForPeriod(userId, period) {
    const edMap = reactionEmojiDays.get(userId);
    if (!edMap || edMap.size === 0) return null;
    const today = todayStr();
    const aggregate = new Map();
    for (const [day, emojiMap] of edMap) {
        let include = false;
        if (period === 'all') include = true;
        else if (period === 'today') include = day === today;
        else if (period === 'month') include = day.startsWith(today.slice(0, 7));
        else if (period === 'week') {
            const d = new Date();
            for (let i = 0; i < 7; i++) {
                if (d.toISOString().slice(0, 10) === day) { include = true; break; }
                d.setDate(d.getDate() - 1);
            }
        }
        if (!include) continue;
        for (const [emoji, count] of emojiMap) {
            aggregate.set(emoji, (aggregate.get(emoji) || 0) + count);
        }
    }
    if (aggregate.size === 0) return null;
    let best = null, bestN = 0;
    for (const [emoji, count] of aggregate) { if (count > bestN) { bestN = count; best = emoji; } }
    return best;
}

function getTotal(daysMap, total, period) {
    if (period === 'all') return total;
    const today = todayStr();
    if (period === 'today') return daysMap.get(today) ?? 0;
    if (period === 'week') {
        let sum = 0;
        for (let i = 0; i < 7; i++) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            sum += daysMap.get(d.toISOString().slice(0, 10)) ?? 0;
        }
        return sum;
    }
    if (period === 'month') {
        const prefix = today.slice(0, 7);
        let sum = 0;
        for (const [k, v] of daysMap.entries()) {
            if (k.startsWith(prefix)) sum += v;
        }
        return sum;
    }
    return 0;
}

async function checkMessageMilestone(message) {
    const userId = message.author.id;
    const member = message.member;
    const now    = Date.now();
    const today  = todayStr();

    // ── Raw counter — always increments, exactly like before this security update.
    // Powers /rank, /profile, the leaderboard, and message milestones below.
    const count  = (messageCounts.get(userId) || 0) + 1;
    messageCounts.set(userId, count);
    let dMap = messageDays.get(userId);
    if (!dMap) { dMap = new Map(); messageDays.set(userId, dMap); }
    dMap.set(today, (dMap.get(today) ?? 0) + 1);

    // ── XP-eligible counter — separate, rate-limited/deduped, feeds rank progression AND
    // media-unlock eligibility via monthlyActivityScore(). Freezes during an open security
    // restriction or an active Discord timeout ("freeze progression", not the raw stats above).
    const isFrozen = restrictedMembers.has(userId) ||
        (member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > now);
    if (!isFrozen && now - (lastXpMessageAt.get(userId) ?? 0) >= 60_000) {
        const normalized = message.content.trim().toLowerCase().replace(/\s+/g, ' ');
        let isDuplicate = false;
        if (normalized) {
            const recent = recentMessageContent.get(userId) || [];
            isDuplicate = recent.includes(normalized);
            if (!isDuplicate) {
                recent.push(normalized);
                if (recent.length > 5) recent.shift();
                recentMessageContent.set(userId, recent);
            }
        }
        if (!isDuplicate) {
            lastXpMessageAt.set(userId, now);

            let xpDMap = xpMessageDays.get(userId);
            if (!xpDMap) { xpDMap = new Map(); xpMessageDays.set(userId, xpDMap); }
            xpDMap.set(today, (xpDMap.get(today) ?? 0) + 1);

            // Record a qualifying day for media-unlock eligibility, then check it.
            let qDays = qualifyingDays.get(userId);
            if (!qDays) { qDays = new Set(); qualifyingDays.set(userId, qDays); }
            qDays.add(today);
            if (member) checkMediaUnlockEligibility(member).catch(() => {});
        }
    }

    // Every 10 messages: sync rank (messages contribute to activity score)
    // Data persisted via Discord backup every 60s — no per-message Firestore writes
    if (count % 10 === 0) {
        if (member) assignVoiceRank(member, monthlyActivityScore(userId)).catch(() => {});
    }

    const idx = MILESTONE_THRESHOLDS.indexOf(count);
    if (idx === -1) return;
    const emoji = MILESTONE_EMOJIS[idx] || '🎉';

    try {
        const mileCh = await client.channels.fetch(BUMP_CHANNEL_ID);
        await mileCh.send({
            content: `<@${userId}>`,
            embeds: [{
                color: 0x22c55e,
                title: `${emoji} Message Milestone!`,
                description: `**${message.member?.displayName || message.author.username}** just hit **${count.toLocaleString()} messages** in the server! Keep it up! 🎉`,
                thumbnail: { url: message.author.displayAvatarURL({ dynamic: true, size: 128 }) },
                timestamp: new Date().toISOString(),
            }],
        });
    } catch (e) {
        console.error('[BeastBot] Milestone post failed:', e.message);
    }
}

async function checkAnniversaries() {
    try {
        const channel = await client.channels.fetch(LOG_CHANNEL_ID);
        const guild   = channel.guild;
        await guild.members.fetch();
        const now   = new Date();
        const today = `${now.getMonth()}-${now.getDate()}`;

        guild.members.cache.forEach(async (member) => {
            if (member.user.bot) return;
            const joined = member.joinedAt;
            if (!joined) return;
            const joinDay = `${joined.getMonth()}-${joined.getDate()}`;
            if (joinDay !== today) return;

            const yearsInServer = now.getFullYear() - joined.getFullYear();
            if (yearsInServer < 1) return;

            try {
                await channel.send({
                    embeds: [{
                        color: 0xfbbf24,
                        title: '🎂 Server Anniversary!',
                        description: `**${member.displayName}** has been in the server for **${yearsInServer} year${yearsInServer > 1 ? 's' : ''}** today!`,
                        thumbnail: { url: member.user.displayAvatarURL({ dynamic: true, size: 128 }) },
                        timestamp: new Date().toISOString(),
                    }],
                });
            } catch (_) {}
        });
    } catch (e) {
        console.error('[BeastBot] Anniversary check failed:', e.message);
    }
}

// ── Gleam Giveaway Finder ─────────────────────────────────────────────────────

const postedGiveawayIds = new Set();

// Categories in display order — first keyword match wins
const GIVEAWAY_CATEGORIES = [
    {
        name: '🎮 Gaming',
        color: 0x22c55e, // green
        keywords: [
            'game', 'steam', 'xbox', 'playstation', 'ps4', 'ps5', 'nintendo', 'switch',
            'roblox', 'robux', 'gaming', 'gamer', 'valorant', 'minecraft', 'fortnite',
            'csgo', 'dota', 'league of legends', 'esport', 'console', 'dlc', 'battle pass',
            'twitch drops', 'pase batallas', // "pase batallas" = battle pass in Spanish
        ],
    },
    {
        name: '💻 Tech & Gadgets',
        color: 0x3b82f6, // blue
        keywords: [
            'tech', 'gadget', 'gpu', 'cpu', 'monitor', 'keyboard', 'mouse', 'headset',
            'headphones', 'phone', 'laptop', 'hardware', 'zotac', 'iphone', 'android',
            'apple', 'samsung', '3d print', 'computer', 'printer', 'modular',
        ],
    },
    {
        name: '🎵 Music & Entertainment',
        color: 0xa855f7, // purple
        keywords: [
            'music', 'guitar', 'album', 'podcast', 'movie', 'film', 'concert', 'vinyl',
            'band', 'song', 'spotify', 'series', 'netflix', 'signed ', 'sherlock',
            'resident evil', 'village of shadows', 'blueprints',
        ],
    },
    {
        name: '🛍️ Lifestyle & Prizes',
        color: 0xf97316, // orange
        keywords: [
            'gift card', 'sofa', 'furniture', 'food', 'drink', 'coffee', 'tea', 'beauty',
            'skincare', 'wellness', 'sleep', 'knife', 'paracord', 'supplement', 'fitness',
            'sport', 'fashion', 'clothing', 'krispy kreme', 'cash', '$', '€', '£',
        ],
    },
];

const GIVEAWAY_OTHER = { name: '🎁 Other', color: 0xfbbf24 };

function classifyGiveaway(title) {
    const lower = title.toLowerCase();
    for (const cat of GIVEAWAY_CATEGORIES) {
        if (cat.keywords.some(k => lower.includes(k))) return cat;
    }
    return GIVEAWAY_OTHER;
}


async function fetchGleamGiveaways() {
    try {
        const res = await fetch('https://sweepsdb.com/', {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Accept': 'text/html',
            },
        });
        if (!res.ok) { console.error('[BeastBot] SweepsDB returned:', res.status); return []; }
        const html = await res.text();

        // Split into contest blocks by the contest_title anchor
        const blocks = html.split('<a class="contest_title"');
        const results = [];

        for (let i = 1; i < blocks.length; i++) {
            const block = blocks[i];

            // Only keep Gleam platform giveaways
            if (!block.includes("Platform: Gleam")) continue;

            // Extract go/ ID and slug
            const hrefMatch  = block.match(/href="go\/(\d+)"/);
            const titleMatch = block.match(/^[^>]*>([^<]+)/);
            if (!hrefMatch || !titleMatch) continue;

            const id    = hrefMatch[1];
            const title = titleMatch[1].trim().replace(/\s+/g, ' ');
            if (!id || !title || postedGiveawayIds.has(id)) continue;

            // Extract "ends in" text
            const endsMatch = block.match(/Ends in <span[^>]*>([^<]+)<\/span>/);
            const endsIn    = endsMatch ? endsMatch[1].trim() : null;

            // Extract entry count
            const entriesMatch = block.match(/<span class='text-color-tertiary'>(\d+)<\/span>/);
            const entries      = entriesMatch ? parseInt(entriesMatch[1]) : null;

            results.push({ id, title, sweepsId: id, endsIn, entries });
        }

        // Set contest URLs (SweepsDB redirect — daily limit of 10 applies)
        for (const g of results) {
            g.contestUrl = `https://sweepsdb.com/go/${g.sweepsId}`;
        }

        return results;
    } catch (e) {
        console.error('[BeastBot] Failed to fetch from SweepsDB:', e.message);
        return [];
    }
}

async function checkAndPostGiveaways() {
    const giveaways = await fetchGleamGiveaways();
    if (giveaways.length === 0) { console.log('[BeastBot] Giveaway check: no new Gleam giveaways found'); return; }

    // Mark all as posted before sending
    giveaways.forEach(g => postedGiveawayIds.add(g.id));

    try {
        const channel = await client.channels.fetch(GIVEAWAY_CHANNEL_ID);

        // Group by category, preserving display order
        const groupMap = new Map();
        for (const g of giveaways) {
            const cat = classifyGiveaway(g.title);
            if (!groupMap.has(cat.name)) groupMap.set(cat.name, { cat, items: [] });
            groupMap.get(cat.name).items.push(g);
        }

        // Post a header message, then one embed per category
        await channel.send(
            `🎁 **${giveaways.length} Active Gleam Giveaway${giveaways.length !== 1 ? 's' : ''}** — <t:${Math.floor(Date.now() / 1000)}:R>`
        );

        const MAX_DESC = 4000;
        let totalEmbeds = 0;

        for (const { cat, items } of groupMap.values()) {
            // Build lines for this category
            const lines = items.map(g => {
                const meta = [
                    g.endsIn  ? `⏳ ${g.endsIn}`                          : null,
                    g.entries ? `🎟️ ${g.entries.toLocaleString()} entries` : null,
                ].filter(Boolean).join('  •  ');
                return `**[${g.title}](${g.contestUrl})**${meta ? `\n${meta}` : ''}`;
            });

            // Split into chunks if needed
            const chunks = [];
            let current = '';
            for (const line of lines) {
                const sep = current ? '\n\n' : '';
                if (current.length + sep.length + line.length > MAX_DESC) {
                    chunks.push(current);
                    current = line;
                } else {
                    current += sep + line;
                }
            }
            if (current) chunks.push(current);

            for (let i = 0; i < chunks.length; i++) {
                await channel.send({
                    embeds: [{
                        color: cat.color,
                        title: `${cat.name} (${items.length})${chunks.length > 1 ? ` — part ${i + 1}` : ''}`,
                        description: chunks[i],
                        footer: { text: '⚠️ SweepsDB has a daily limit of 10 links per person • Click wisely!' },
                    }],
                });
                totalEmbeds++;
            }
        }

        console.log(`[BeastBot] 🎁 Posted ${giveaways.length} Gleam giveaway(s) across ${totalEmbeds} embed(s)`);
    } catch (e) {
        console.error('[BeastBot] Failed to post giveaways:', e.message);
    }
}

function scheduleGiveawayCheck() {
    // Fire at 9:00 AM and 9:00 PM UTC daily
    function msUntilNext9() {
        const now = new Date();
        const h = now.getUTCHours();
        const next = new Date(now);
        next.setUTCMinutes(0, 0, 0);
        if (h < 9)       next.setUTCHours(9);
        else if (h < 21)  next.setUTCHours(21);
        else { next.setUTCDate(next.getUTCDate() + 1); next.setUTCHours(9); }
        return next - now;
    }
    function tick() {
        checkAndPostGiveaways();
        setTimeout(tick, msUntilNext9());
    }
    const delay = msUntilNext9();
    console.log(`[BeastBot] 🎁 Next giveaway check in ${Math.round(delay / 60000)}m`);
    setTimeout(tick, delay);
}

// ── Temp Voice Channel logic ──────────────────────────────────────────────────

async function logToChannel(msg) {
    try {
        const ch = await client.channels.fetch(LOG_CHANNEL_ID);
        await ch.send(msg);
    } catch (_) {}
}

// ── Custom VCs: Waiting Room + public panel ──────────────────────────────────
// Members wait in the Waiting Room (TEMP_VC_TRIGGER_ID) and use one public panel in
// #create-a-vc to make a room, edit it, lock/unlock it, hand it over, or ask to join one.
// Nothing is ephemeral: every reply is public, and short-lived ones delete themselves.
// Rooms are always visible; private ones deny Connect to @everyone, so the only way in
// is a request accepted by someone inside. State lives in botConfig/customVc.
const CVC_PANEL_CHANNEL_NAME = 'create-a-vc';
const CVC_WAITING_ROOM_NAME  = '⏳ Waiting Room';
const CVC_ACCENT             = 0x8b5cf6;
const CVC_REQUEST_TTL        = 2 * 60 * 1000;  // unanswered join requests expire after this
const CVC_RESOLVED_TTL       = 60 * 1000;      // resolved requests / notices hang around this long
const CVC_ERROR_TTL          = 8 * 1000;       // "you can't do that" replies
let   cvcPanelChannelId = null;
let   cvcPanelMessageId = null;
let   cvcLoaded         = false;               // guards saves so an empty map never overwrites Firestore
// `${requesterId}:${targetId}` → { vcId, message, cmdMessage, timer }
const cvcPendingRequests = new Map();
let   cvcRefreshTimer = null;
let   cvcBumpTimer    = null;
let   cvcSaveTimer    = null;
let   cvcPanelQueue   = Promise.resolve();     // serialises panel edits/reposts

const cvcNoPings = { parse: [] };

function cvcAutoDelete(msg, ms) {
    if (msg && ms) setTimeout(() => msg.delete().catch(() => {}), ms);
}

// Public reply to an interaction; deleted after `ms` (0 = keep)
async function cvcReply(interaction, content, ms = CVC_ERROR_TTL, extra = {}) {
    const payload = { content, allowedMentions: cvcNoPings, ...extra };
    try {
        if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
        else await interaction.reply(payload);
        if (ms) setTimeout(() => interaction.deleteReply().catch(() => {}), ms);
    } catch (e) { console.error('[CustomVC] reply failed:', e.message); }
}

function cvcFindOwnedVc(userId) {
    for (const [id, d] of tempVoiceChannels) if (d.ownerId === userId) return id;
    return null;
}

function cvcHumans(ch) {
    return ch ? [...ch.members.values()].filter(m => !m.user.bot) : [];
}

function cvcIsFull(ch) {
    return ch.userLimit > 0 && cvcHumans(ch).length >= ch.userLimit;
}

// Longest-present member still in the room (falls back to anyone inside)
function cvcLongestMember(ch, d, excludeId = null) {
    const inside = cvcHumans(ch).filter(m => m.id !== excludeId);
    if (!inside.length) return null;
    inside.sort((a, b) => (d.joinedAt[a.id] ?? Infinity) - (d.joinedAt[b.id] ?? Infinity));
    return inside[0];
}

function cvcScheduleSave() {
    if (!cvcLoaded) return;
    clearTimeout(cvcSaveTimer);
    cvcSaveTimer = setTimeout(() => {
        const out = {};
        for (const [id, d] of tempVoiceChannels) {
            out[id] = { ownerId: d.ownerId, ownerName: d.ownerName, private: !!d.private, joinedAt: d.joinedAt || {} };
        }
        firestoreMergeStringField('botConfig', 'customVc', 'vcsJson', JSON.stringify(out));
    }, 2000);
}

// ── Panel ────────────────────────────────────────────────────────────────────
function cvcBuildPanel(guild) {
    const rooms = [...tempVoiceChannels]
        .map(([id, d]) => ({ ch: guild.channels.cache.get(id), d }))
        .filter(r => r.ch);

    const list = rooms.length
        ? rooms.map(({ ch, d }) =>
            `${d.private ? '🔒' : '🔓'} **${ch.name}** · ${cvcHumans(ch).length}/${ch.userLimit || '∞'}` +
            (d.ownerId ? ` · 👑 <@${d.ownerId}>` : '')).join('\n')
        : '-# No rooms open yet. Be the first.';

    const people = [];
    for (const { ch, d } of rooms) {
        for (const m of cvcHumans(ch)) people.push({ m, ch, d });
    }

    const askMenu = new StringSelectMenuBuilder().setCustomId('cvc:ask').setPlaceholder('🙋 Ask to join… pick someone inside');
    if (people.length) {
        askMenu.addOptions(people.slice(0, 25).map(({ m, ch, d }) => ({
            label: m.displayName.slice(0, 100),
            value: m.id,
            description: `${d.private ? '🔒' : '🔓'} ${ch.name} (${cvcHumans(ch).length}/${ch.userLimit || '∞'})`.slice(0, 100),
        })));
    } else {
        askMenu.addOptions({ label: 'Nobody is in a room yet', value: 'none' }).setDisabled(true);
    }

    return new ContainerBuilder()
        .setAccentColor(CVC_ACCENT)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `## 🔊 Voice Rooms\nHop in <#${TEMP_VC_TRIGGER_ID}>, then make your own space.\n` +
            '-# 🔓 public: anyone can join · 🔒 private: ask someone inside (be in voice so I can move you)',
        ))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(list))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('cvc:create:pub').setLabel('Create public').setEmoji('🔓').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('cvc:create:priv').setLabel('Create private').setEmoji('🔒').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('cvc:edit').setLabel('Edit my room').setEmoji('✏️').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('cvc:lock').setLabel('Lock / unlock').setEmoji('🔁').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('cvc:delete').setLabel('Delete my room').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
            ),
            new ActionRowBuilder().addComponents(askMenu),
            new ActionRowBuilder().addComponents(
                new UserSelectMenuBuilder().setCustomId('cvc:transfer').setPlaceholder('👑 Hand your room to…'),
            ),
        );
}

async function cvcGetPanelChannel() {
    if (!cvcPanelChannelId) return null;
    return client.channels.cache.get(cvcPanelChannelId) || await client.channels.fetch(cvcPanelChannelId).catch(() => null);
}

function cvcQueue(fn) {
    cvcPanelQueue = cvcPanelQueue.then(fn).catch(e => console.error('[CustomVC] panel op failed:', e.message));
    return cvcPanelQueue;
}

// Delete the old panel and post a fresh one at the bottom of the channel
function cvcRepostPanel() {
    return cvcQueue(async () => {
        const ch = await cvcGetPanelChannel();
        if (!ch) return;
        const msg = await ch.send({ flags: MessageFlags.IsComponentsV2, components: [cvcBuildPanel(ch.guild)], allowedMentions: cvcNoPings });
        const oldId = cvcPanelMessageId;
        cvcPanelMessageId = msg.id;
        firestoreMergeStringField('botConfig', 'customVc', 'panelMessageId', msg.id);
        if (oldId) ch.messages.delete(oldId).catch(() => {});
    });
}

// Edit the panel in place (live room list + "Ask to join" options)
function cvcRefreshPanel(delay = 3000) {
    clearTimeout(cvcRefreshTimer);
    cvcRefreshTimer = setTimeout(() => cvcQueue(async () => {
        const ch = await cvcGetPanelChannel();
        if (!ch) return;
        const msg = cvcPanelMessageId ? await ch.messages.fetch(cvcPanelMessageId).catch(() => null) : null;
        if (!msg) { cvcPanelMessageId = null; cvcRepostPanel(); return; }
        await msg.edit({ flags: MessageFlags.IsComponentsV2, components: [cvcBuildPanel(ch.guild)], allowedMentions: cvcNoPings });
    }), delay);
}

// Any message landing in the panel channel pushes the panel back to the bottom (debounced)
function cvcNoteMessage(message) {
    if (!cvcPanelChannelId || message.channelId !== cvcPanelChannelId) return;
    if (message.id === cvcPanelMessageId) return;
    if (message.author.id === client.user?.id && message.flags?.has(MessageFlags.IsComponentsV2)) return; // a panel
    clearTimeout(cvcBumpTimer);
    cvcBumpTimer = setTimeout(async () => {
        const ch = await cvcGetPanelChannel();
        if (ch && ch.lastMessageId === cvcPanelMessageId) return; // already at the bottom
        clearTimeout(cvcRefreshTimer);
        cvcRepostPanel();
    }, 5000);
}

// Short public notice in the panel channel
async function cvcNotice(content, ms = CVC_RESOLVED_TTL) {
    const ch = await cvcGetPanelChannel();
    if (!ch) return;
    const msg = await ch.send({ content, allowedMentions: cvcNoPings }).catch(() => null);
    cvcAutoDelete(msg, ms);
}

// ── Ownership ────────────────────────────────────────────────────────────────
async function cvcSetOwner(vcId, newOwner) {
    const d  = tempVoiceChannels.get(vcId);
    const ch = client.channels.cache.get(vcId);
    if (!d || !ch) return;
    const oldId = d.ownerId;
    d.ownerId   = newOwner.id;
    d.ownerName = newOwner.displayName;
    // Old owner keeps Connect so they can come back; only the owner perk goes
    if (oldId && oldId !== newOwner.id) await ch.permissionOverwrites.edit(oldId, { PrioritySpeaker: null }).catch(() => {});
    await ch.permissionOverwrites.edit(newOwner.id, { Connect: true, ViewChannel: true, Speak: true, Stream: true, PrioritySpeaker: true }).catch(() => {});
    cvcScheduleSave();
    cvcRefreshPanel();
}

// ── Create ───────────────────────────────────────────────────────────────────
async function createCustomVC(member, name, limit, isPrivate) {
    const guild   = member.guild;
    const waiting = guild.channels.cache.get(TEMP_VC_TRIGGER_ID);

    // One room per owner: an old empty one goes now, an occupied one is handed on
    const oldId = cvcFindOwnedVc(member.id);
    if (oldId) {
        const oldCh = guild.channels.cache.get(oldId);
        const oldD  = tempVoiceChannels.get(oldId);
        const heir  = oldCh ? cvcLongestMember(oldCh, oldD, member.id) : null;
        if (heir) await cvcSetOwner(oldId, heir);
        else {
            if (oldD?.deleteTimer) clearTimeout(oldD.deleteTimer);
            tempVoiceChannels.delete(oldId);
            if (oldCh) await oldCh.delete('Custom VC: owner made a new room').catch(() => {});
        }
    }

    const mgmt = [
        PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.MuteMembers,
        PermissionFlagsBits.DeafenMembers, PermissionFlagsBits.Connect, PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Speak, PermissionFlagsBits.SendMessages,
    ];
    const permOverwrites = [
        // Owner can talk, stream and get in, but can't edit the channel (that goes through the panel)
        {
            id: member.id,
            allow: [
                PermissionFlagsBits.Connect, PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Speak,
                PermissionFlagsBits.Stream, PermissionFlagsBits.UseVAD, PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.PrioritySpeaker,
            ],
        },
        // Bot — manages, moves members in, deletes it later
        {
            id: client.user.id,
            allow: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.Connect, PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
        },
        // Quarantine role — can't see or enter
        { id: QUARANTINE_ROLE_ID, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
    ];
    if (MOD_ROLE_ID) permOverwrites.push({ id: MOD_ROLE_ID, allow: mgmt });
    const guildOwner = await guild.fetchOwner().catch(() => null);
    if (guildOwner && guildOwner.id !== member.id) permOverwrites.push({ id: guildOwner.id, allow: mgmt });
    // Private: visible to everyone, but only accepted people can connect
    if (isPrivate) permOverwrites.push({ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect] });

    const ch = await guild.channels.create({
        name,
        type: ChannelType.GuildVoice,
        parent: waiting?.parentId || null,
        userLimit: limit || 0,
        permissionOverwrites: permOverwrites,
        reason: `Custom VC for ${member.user.tag}`,
    });

    tempVoiceChannels.set(ch.id, {
        ownerId: member.id,
        ownerName: member.displayName,
        private: !!isPrivate,
        joinedAt: { [member.id]: Date.now() },
        renames: [],
        deleteTimer: null,
    });
    cvcScheduleSave();

    await member.voice.setChannel(ch).catch(() => {});
    cvcRefreshPanel();

    // Short guide in the VC's own text chat (small delay so Discord finishes setting it up)
    setTimeout(() => {
        ch.send({
            embeds: [{
                color: CVC_ACCENT,
                title: `${isPrivate ? '🔒' : '🔓'} ${name}`,
                description:
                    `${member}, this is your room. It closes **1 min after everyone leaves**.\n\n` +
                    `Rename it, change the limit, lock/unlock it or hand it over from the panel in <#${cvcPanelChannelId}>.\n` +
                    (isPrivate ? 'People ask to join from the panel, and you (or anyone they ask) can accept.\n' : '') +
                    '🎙️ Want to record? Use the panel below.\n' +
                    '\n💤 `/afk` · ⏰ `/leavetimer` · `/cleartimer`',
            }],
        }).catch(() => {})
            // then the red "Record this chat" card, under the guide
            .then(() => postRecordingStation(ch, ch, { ownerId: member.id, kind: 'room' }))
            .catch(e => console.error('[Recorder] room station failed:', e.message));
    }, 1500);

    console.log(`[BeastBot] 🔊 Created custom VC "${name}" (${isPrivate ? 'private' : 'public'}, limit ${limit || '∞'}) for ${member.user.tag}`);
    await logToChannel(`✅ **Custom VC created:** \`${name}\` (${isPrivate ? 'private' : 'public'}) by ${member.user.tag}`);
    return ch;
}

// Does this member have a standing Connect overwrite on the room ("Always allow")?
function cvcHasPermanentAccess(ch, userId) {
    return !!ch.permissionOverwrites.cache.get(userId)?.allow.has(PermissionFlagsBits.Connect);
}

// Move someone into a room even if it's private or full. The bot's Move Members permission
// bypasses the user limit; a short-lived Connect overwrite covers private rooms, and it's
// removed again afterwards unless they had permanent access, so they can't rejoin by themselves.
async function cvcDragIn(ch, member) {
    const hadAccess = cvcHasPermanentAccess(ch, member.id);
    if (!hadAccess) await ch.permissionOverwrites.edit(member.id, { Connect: true, ViewChannel: true });
    const moved = await member.voice.setChannel(ch).then(() => true).catch(() => false);
    if (!hadAccess) await ch.permissionOverwrites.delete(member.id).catch(() => {});
    return moved;
}

// ── Join requests ────────────────────────────────────────────────────────────
// Works out what should happen when `requester` asks `targetId` to let them in.
// The requester has to be in voice (any channel) so the bot can move them.
// Returns { kind: 'error' | 'done' | 'request', content, components?, pingIds? }
async function cvcBuildJoinRequest(guild, requester, targetId) {
    const target = guild.members.cache.get(targetId) || await guild.members.fetch(targetId).catch(() => null);
    if (!target || target.user.bot) return { kind: 'error', content: "❌ Couldn't find that person." };
    if (target.id === requester.id) return { kind: 'error', content: "😅 That's you." };

    const vcId = target.voice.channelId;
    const d    = vcId && tempVoiceChannels.get(vcId);
    const ch   = d && guild.channels.cache.get(vcId);
    if (!ch) return { kind: 'error', content: `❌ **${target.displayName}** isn't in a room right now.` };
    if (requester.voice.channelId === vcId) return { kind: 'error', content: `You're already in **${ch.name}** 🙂` };
    if (!requester.voice.channelId) {
        return { kind: 'error', content: `🎧 ${requester}, join a voice channel first (<#${TEMP_VC_TRIGGER_ID}> works) so I can move you in.` };
    }

    // Public with space, or private but they already have permanent access → straight in
    const full = cvcIsFull(ch);
    if (!full && (!d.private || cvcHasPermanentAccess(ch, requester.id))) {
        const moved = await requester.voice.setChannel(ch).then(() => true).catch(() => false);
        if (moved) return { kind: 'done', content: d.private
            ? `🔑 ${requester} has permanent access to **${ch.name}**, so they've been moved right in.`
            : `🔓 **${ch.name}** is public, so ${requester} has been moved right in.` };
        return { kind: 'error', content: `❌ Couldn't move ${requester} into **${ch.name}**. Try again in a moment.` };
    }

    if (cvcPendingRequests.has(`${requester.id}:${target.id}`)) {
        return { kind: 'error', content: `⏳ You've already asked **${target.displayName}**. Hang tight.` };
    }

    const ids = `${requester.id}:${target.id}:${vcId}`;
    return {
        kind: 'request',
        vcId,
        targetId: target.id,
        content: `🙋 ${target}, **${requester.displayName}** wants to join **${ch.name}**` +
            (full ? ` (it's full, ${cvcHumans(ch).length}/${ch.userLimit}, but I can squeeze them in)` : '') + '.\n' +
            `-# Only ${target.displayName} can answer · 🚪 once: can't rejoin after leaving · 🔑 always: can come and go · expires in 2 min`,
        pingIds: [target.id],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`cvc:once:${ids}`).setLabel('Let in once').setEmoji('🚪').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`cvc:perm:${ids}`).setLabel('Always allow').setEmoji('🔑').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`cvc:dec:${ids}`).setLabel('Decline').setEmoji('✖️').setStyle(ButtonStyle.Danger),
        )],
    };
}

// Posts the outcome of cvcBuildJoinRequest. `send(payload)` must return the posted Message.
// `cmdMessage` (a typed !vcreq) is tidied up together with the request.
async function cvcSendJoinRequest(guild, requester, targetId, send, cmdMessage = null) {
    const res = await cvcBuildJoinRequest(guild, requester, targetId);
    const msg = await send({
        content: res.content,
        components: res.components || [],
        allowedMentions: res.pingIds ? { users: res.pingIds } : cvcNoPings,
    }).catch(e => { console.error('[CustomVC] request send failed:', e.message); return null; });

    if (res.kind !== 'request') {
        const ttl = res.kind === 'error' ? CVC_ERROR_TTL : CVC_RESOLVED_TTL;
        cvcAutoDelete(msg, ttl);
        cvcAutoDelete(cmdMessage, ttl);
        return;
    }
    if (!msg) return;

    const key = `${requester.id}:${res.targetId}`;
    const timer = setTimeout(async () => {
        if (!cvcPendingRequests.has(key)) return;
        cvcPendingRequests.delete(key);
        await msg.edit({ content: `⌛ **${requester.displayName}**'s request expired.`, components: [], allowedMentions: cvcNoPings }).catch(() => {});
        cvcAutoDelete(msg, 30 * 1000);
        cvcAutoDelete(cmdMessage, 30 * 1000);
    }, CVC_REQUEST_TTL);
    cvcPendingRequests.set(key, { vcId: res.vcId, message: msg, cmdMessage, timer });
}

async function cvcHandleRequestAnswer(interaction) {
    const [, action, requesterId, targetId, vcId] = interaction.customId.split(':');
    if (interaction.user.id !== targetId) {
        await cvcReply(interaction, `Only <@${targetId}> can answer this one.`);
        return;
    }
    const key     = `${requesterId}:${targetId}`;
    const pending = cvcPendingRequests.get(key);
    const finish  = async (content) => {
        await interaction.update({ content, components: [], allowedMentions: cvcNoPings }).catch(() => {});
        cvcAutoDelete(interaction.message, CVC_RESOLVED_TTL);
        if (pending) {
            clearTimeout(pending.timer);
            cvcPendingRequests.delete(key);
            cvcAutoDelete(pending.cmdMessage, CVC_RESOLVED_TTL);
        }
    };

    if (!pending) return finish('⌛ This request expired.');
    const ch = interaction.guild.channels.cache.get(vcId);
    if (!ch || !tempVoiceChannels.has(vcId)) return finish('❌ That room has closed.');

    if (action === 'dec') return finish(`✖️ <@${targetId}> passed on <@${requesterId}>'s request to join **${ch.name}**.`);

    const requester = interaction.guild.members.cache.get(requesterId) || await interaction.guild.members.fetch(requesterId).catch(() => null);
    const inVoice   = !!requester?.voice.channelId;

    try {
        if (action === 'perm') {
            // Permanent: a standing Connect overwrite, so they can leave and come back (even if not in voice now)
            await ch.permissionOverwrites.edit(requesterId, { Connect: true, ViewChannel: true });
            const moved = inVoice && requester.voice.channelId !== vcId
                ? await requester.voice.setChannel(ch).then(() => true).catch(() => false)
                : false;
            return finish(`🔑 <@${targetId}> gave <@${requesterId}> permanent access to **${ch.name}**` +
                (moved ? ', and moved them in.' : '. They can hop in anytime.'));
        }

        // One time: they need to be in voice so the bot can drag them in (works even if the room is full)
        if (!inVoice) return finish(`🎧 <@${requesterId}> left voice, so they couldn't be moved in. They'll need to ask again.`);
        const moved = await cvcDragIn(ch, requester);
        if (!moved) return finish(`❌ Couldn't move <@${requesterId}> into **${ch.name}**. They can ask again.`);
        return finish(`🚪 <@${targetId}> let <@${requesterId}> into **${ch.name}** (one time).`);
    } catch (e) {
        console.error('[CustomVC] accept failed:', e.message);
        return finish("❌ Couldn't let them in. Try again in a moment.");
    }
}

// ── Panel interactions (customId prefix `cvc:`) ─────────────────────────────
async function handleCustomVcInteraction(interaction) {
    const id     = interaction.customId;
    const member = interaction.member;
    const guild  = interaction.guild;

    // Create (button → modal)
    if (interaction.isButton() && id.startsWith('cvc:create:')) {
        if (member.voice.channelId !== TEMP_VC_TRIGGER_ID) {
            return cvcReply(interaction, `👋 ${member}, hop into <#${TEMP_VC_TRIGGER_ID}> first, then hit the button again.`);
        }
        const mode  = id.endsWith(':priv') ? 'priv' : 'pub';
        const modal = new ModalBuilder()
            .setCustomId(`cvc:create_modal:${mode}`)
            .setTitle(mode === 'priv' ? '🔒 New private room' : '🔓 New public room')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('name').setLabel('Room name').setStyle(TextInputStyle.Short)
                        .setMaxLength(100).setRequired(true).setValue(`${member.displayName}'s Space`.slice(0, 100)),
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('limit').setLabel('Max people (1–99, blank = no limit)').setStyle(TextInputStyle.Short)
                        .setMaxLength(2).setRequired(false).setPlaceholder('e.g. 4'),
                ),
            );
        return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && id.startsWith('cvc:create_modal:')) {
        const isPrivate = id.endsWith(':priv');
        const name      = interaction.fields.getTextInputValue('name').trim();
        const limitRaw  = interaction.fields.getTextInputValue('limit').trim();
        const limit     = limitRaw ? parseInt(limitRaw, 10) : 0;
        if (!name) return cvcReply(interaction, '❌ The room needs a name.');
        if (limitRaw && (!/^\d+$/.test(limitRaw) || limit < 1 || limit > 99)) return cvcReply(interaction, '❌ Max people has to be a number from 1 to 99 (or blank).');
        if (member.voice.channelId !== TEMP_VC_TRIGGER_ID) {
            return cvcReply(interaction, `👋 ${member}, hop into <#${TEMP_VC_TRIGGER_ID}> first, then try again.`);
        }
        await interaction.deferReply();
        try {
            await createCustomVC(member, name, limit, isPrivate);
        } catch (e) {
            console.error('[CustomVC] create failed:', e.message);
            await logToChannel(`❌ **Custom VC creation FAILED** for ${member.user.tag}\n\`\`\`${e.message}\`\`\``);
            return cvcReply(interaction, "❌ Couldn't create the room. Try again in a moment.");
        }
        return cvcReply(interaction,
            `${isPrivate ? '🔒' : '🔓'} ${member} opened **${name}** · ${isPrivate ? 'private' : 'public'}${limit ? ` · ${limit} max` : ''}`,
            CVC_RESOLVED_TTL);
    }

    // Everything below needs the person to own a room
    const vcId = cvcFindOwnedVc(member.id);
    const d    = vcId && tempVoiceChannels.get(vcId);
    const ch   = d && guild.channels.cache.get(vcId);

    if (interaction.isButton() && id === 'cvc:edit') {
        if (!ch) return cvcReply(interaction, `${member}, you don't own a room right now.`);
        const modal = new ModalBuilder()
            .setCustomId(`cvc:edit_modal:${vcId}`)
            .setTitle('✏️ Edit your room')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('name').setLabel('Room name').setStyle(TextInputStyle.Short)
                        .setMaxLength(100).setRequired(true).setValue(ch.name),
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('limit').setLabel('Max people (1–99, blank = no limit)').setStyle(TextInputStyle.Short)
                        .setMaxLength(2).setRequired(false).setValue(ch.userLimit ? String(ch.userLimit) : ''),
                ),
            );
        return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && id.startsWith('cvc:edit_modal:')) {
        if (!ch || vcId !== id.split(':')[2]) return cvcReply(interaction, `${member}, you don't own that room anymore.`);
        const name     = interaction.fields.getTextInputValue('name').trim();
        const limitRaw = interaction.fields.getTextInputValue('limit').trim();
        const limit    = limitRaw ? parseInt(limitRaw, 10) : 0;
        if (!name) return cvcReply(interaction, '❌ The room needs a name.');
        if (limitRaw && (!/^\d+$/.test(limitRaw) || limit < 1 || limit > 99)) return cvcReply(interaction, '❌ Max people has to be a number from 1 to 99 (or blank).');

        await interaction.deferReply();
        const changes = [];
        let note = '';
        if (limit !== ch.userLimit) {
            await ch.setUserLimit(limit).catch(() => {});
            changes.push(`limit ${limit || '∞'}`);
        }
        if (name !== ch.name) {
            // Discord allows 2 renames per channel per 10 min; past that the request just hangs, so check first
            d.renames = (d.renames || []).filter(t => Date.now() - t < 10 * 60 * 1000);
            if (d.renames.length >= 2) {
                note = '\n-# Discord only allows 2 renames every 10 minutes, so the name stays for now.';
            } else {
                d.renames.push(Date.now());
                await ch.setName(name).catch(() => {});
                changes.push(`renamed to **${name}**`);
            }
        }
        cvcRefreshPanel();
        return cvcReply(interaction, (changes.length ? `✏️ ${member} updated their room: ${changes.join(', ')}.` : 'Nothing changed.') + note, 15 * 1000);
    }

    // Delete: ask first (public, owner-only confirm), then move everyone to the Waiting Room and remove it
    if (interaction.isButton() && id === 'cvc:delete') {
        if (!ch) return cvcReply(interaction, `${member}, you don't own a room right now.`);
        return cvcReply(interaction, `🗑️ ${member}, delete **${ch.name}**? Everyone inside goes back to the Waiting Room.`, 20 * 1000, {
            components: [new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`cvc:delyes:${member.id}:${vcId}`).setLabel('Yes, delete it').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
            )],
        });
    }

    if (interaction.isButton() && id.startsWith('cvc:delyes:')) {
        const [, , ownerId, targetVcId] = id.split(':');
        if (interaction.user.id !== ownerId) return cvcReply(interaction, `Only <@${ownerId}> can confirm this.`);
        const room = tempVoiceChannels.get(targetVcId);
        const roomCh = guild.channels.cache.get(targetVcId);
        if (!room || !roomCh || room.ownerId !== ownerId) {
            await interaction.update({ content: '❌ That room is already gone, or isn\'t yours anymore.', components: [] }).catch(() => {});
            return cvcAutoDelete(interaction.message, CVC_ERROR_TTL);
        }
        const name = roomCh.name;
        for (const m of [...roomCh.members.values()]) await m.voice.setChannel(TEMP_VC_TRIGGER_ID).catch(() => {});
        if (room.deleteTimer) clearTimeout(room.deleteTimer);
        tempVoiceChannels.delete(targetVcId);
        await roomCh.delete(`Custom VC: deleted by owner ${interaction.user.tag}`).catch(e => console.error('[CustomVC] delete failed:', e.message));
        cvcScheduleSave();
        cvcRefreshPanel();
        await interaction.update({ content: `🗑️ ${member} closed **${name}**.`, components: [], allowedMentions: cvcNoPings }).catch(() => {});
        return cvcAutoDelete(interaction.message, 30 * 1000);
    }

    if (interaction.isButton() && id === 'cvc:lock') {
        if (!ch) return cvcReply(interaction, `${member}, you don't own a room right now.`);
        const everyone = guild.roles.everyone.id;
        try {
            if (d.private) {
                await ch.permissionOverwrites.edit(everyone, { Connect: null });
            } else {
                // Only the owner and 🔑 permanent guests can rejoin; anyone else inside has to ask if they leave
                await ch.permissionOverwrites.edit(everyone, { Connect: false });
            }
        } catch (e) {
            console.error('[CustomVC] lock toggle failed:', e.message);
            return cvcReply(interaction, "❌ Couldn't change that. Try again in a moment.");
        }
        d.private = !d.private;
        cvcScheduleSave();
        cvcRefreshPanel();
        return cvcReply(interaction, d.private
            ? `🔒 **${ch.name}** is now private. People ask to join from the panel.`
            : `🔓 **${ch.name}** is now public. Anyone can hop in.`, 15 * 1000);
    }

    if (interaction.isUserSelectMenu() && id === 'cvc:transfer') {
        if (!ch) return cvcReply(interaction, `${member}, you don't own a room right now.`);
        const heirMember = guild.members.cache.get(interaction.values[0]) || await guild.members.fetch(interaction.values[0]).catch(() => null);
        if (!heirMember || heirMember.id === member.id || heirMember.user.bot) return cvcReply(interaction, '❌ Pick someone else in your room.');
        if (heirMember.voice.channelId !== vcId) return cvcReply(interaction, `❌ **${heirMember.displayName}** has to be in **${ch.name}** to take it over.`);
        await cvcSetOwner(vcId, heirMember);
        return cvcReply(interaction, `👑 ${member} handed **${ch.name}** to ${heirMember}.`, 30 * 1000);
    }

    if (interaction.isStringSelectMenu() && id === 'cvc:ask') {
        const targetId = interaction.values[0];
        if (targetId === 'none') return interaction.deferUpdate().catch(() => {});
        await cvcSendJoinRequest(guild, member, targetId, async (payload) => {
            await interaction.reply(payload);
            return interaction.fetchReply();
        });
        cvcRefreshPanel(0); // resets the dropdown
        return;
    }

    if (interaction.isButton() && /^cvc:(once|perm|dec):/.test(id)) {
        return cvcHandleRequestAnswer(interaction);
    }
}

// ── Voice events for custom rooms (called from voiceStateUpdate; oldCh !== newCh) ──
async function cvcOnVoiceMove(oldState, newState) {
    const oldCh  = oldState.channelId;
    const newCh  = newState.channelId;
    const member = newState.member || oldState.member;
    const human  = member && !member.user.bot;
    let touched  = false;

    // Joined a room → cancel its delete timer, note when they arrived
    if (newCh && tempVoiceChannels.has(newCh)) {
        const d = tempVoiceChannels.get(newCh);
        if (d.deleteTimer) {
            clearTimeout(d.deleteTimer);
            d.deleteTimer = null;
            console.log(`[BeastBot] 🔊 Member joined "${d.ownerName}'s room" — delete timer cancelled`);
        }
        if (human) {
            d.joinedAt[member.id] = Date.now();
            if (!d.ownerId) await cvcSetOwner(newCh, member);
        }
        touched = true;
    }

    // Left a room → close it after 1 min if empty, or pass ownership on if the owner left
    if (oldCh && tempVoiceChannels.has(oldCh)) {
        const d  = tempVoiceChannels.get(oldCh);
        const ch = newState.guild.channels.cache.get(oldCh);
        if (human) delete d.joinedAt[member.id];

        if (!ch || ch.members.size === 0) {
            if (d.deleteTimer) clearTimeout(d.deleteTimer);
            d.deleteTimer = setTimeout(async () => {
                const live = client.channels.cache.get(oldCh);
                if (live && live.members.size > 0) { d.deleteTimer = null; return; }
                try {
                    if (live) await live.delete('Custom VC: empty for 1 minute');
                    console.log(`[BeastBot] 🔊 Custom VC deleted: "${live?.name ?? oldCh}"`);
                } catch (e) {
                    console.error('[BeastBot] Failed to delete custom VC:', e.message);
                }
                tempVoiceChannels.delete(oldCh);
                cvcScheduleSave();
                cvcRefreshPanel();
            }, 60 * 1000);
            console.log(`[BeastBot] 🔊 "${ch?.name ?? oldCh}" is empty — deleting in 1 minute`);
        } else if (human && member.id === d.ownerId) {
            const heir = cvcLongestMember(ch, d);
            if (heir) {
                await cvcSetOwner(oldCh, heir);
                cvcNotice(`👑 ${member.displayName} left **${ch.name}**, so ${heir} is the owner now.`, 30 * 1000);
            }
        }
        touched = true;
    }

    if (touched) {
        cvcScheduleSave();
        cvcRefreshPanel();
    }
}

// ── Startup: Waiting Room, panel channel, restore rooms ─────────────────────
async function cvcInit() {
    const waiting = await client.channels.fetch(TEMP_VC_TRIGGER_ID).catch(() => null);
    if (!waiting) { console.error('[CustomVC] Waiting Room channel not found'); return; }
    const guild = waiting.guild;
    if (waiting.name !== CVC_WAITING_ROOM_NAME) {
        await waiting.setName(CVC_WAITING_ROOM_NAME, 'Custom VC: Waiting Room').catch(e => console.error('[CustomVC] rename Waiting Room failed:', e.message));
    }

    const doc = await firestoreGet('botConfig', 'customVc');
    let saved = {};
    try { saved = JSON.parse(doc?.vcsJson || '{}'); } catch (_) {}
    cvcPanelChannelId = doc?.panelChannelId || null;
    cvcPanelMessageId = doc?.panelMessageId || null;

    // Restore saved rooms; delete ones that emptied while the bot was down
    for (const [id, s] of Object.entries(saved)) {
        const ch = guild.channels.cache.get(id);
        if (!ch) continue;
        if (ch.members.size === 0) {
            await ch.delete('Custom VC: empty on restart').catch(() => {});
            continue;
        }
        const joinedAt = {};
        for (const m of cvcHumans(ch)) joinedAt[m.id] = s.joinedAt?.[m.id] ?? Date.now();
        tempVoiceChannels.set(id, { ownerId: s.ownerId || null, ownerName: s.ownerName || '', private: !!s.private, joinedAt, renames: [], deleteTimer: null });
    }

    // Old Join-to-Create rooms ("<name>'s Channel") from before this system
    if (waiting.parentId) {
        const isLegacy = ch => ch.type === ChannelType.GuildVoice && ch.parentId === waiting.parentId &&
            ch.id !== TEMP_VC_TRIGGER_ID && !tempVoiceChannels.has(ch.id) && ch.name.endsWith("'s Channel");
        for (const [, ch] of guild.channels.cache.filter(isLegacy)) {
            if (ch.members.size === 0) {
                await ch.delete('Temp VC: orphaned on restart').catch(() => {});
                console.log(`[BeastBot] 🔊 Deleted orphaned temp VC: ${ch.name}`);
                continue;
            }
            const joinedAt = {};
            for (const m of cvcHumans(ch)) joinedAt[m.id] = Date.now();
            const owner = cvcHumans(ch)[0];
            tempVoiceChannels.set(ch.id, { ownerId: owner?.id || null, ownerName: owner?.displayName || '', private: false, joinedAt, renames: [], deleteTimer: null });
        }
    }
    cvcLoaded = true;
    cvcScheduleSave();
    console.log(`[CustomVC] Restored ${tempVoiceChannels.size} room(s)`);

    // Panel channel: saved ID → existing #create-a-vc → create it next to the Waiting Room
    let panelCh = cvcPanelChannelId ? await client.channels.fetch(cvcPanelChannelId).catch(() => null) : null;
    if (!panelCh) panelCh = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === CVC_PANEL_CHANNEL_NAME) || null;
    if (!panelCh) {
        panelCh = await guild.channels.create({
            name: CVC_PANEL_CHANNEL_NAME,
            type: ChannelType.GuildText,
            parent: waiting.parentId || null,
            topic: 'Make your own voice room or ask to join one. Everything here is public.',
            reason: 'Custom VC panel channel',
        }).catch(e => { console.error('[CustomVC] create panel channel failed:', e.message); return null; });
    }
    if (!panelCh) return;
    if (panelCh.id !== cvcPanelChannelId) {
        cvcPanelChannelId = panelCh.id;
        await firestoreMergeStringField('botConfig', 'customVc', 'panelChannelId', panelCh.id);
    }

    // Reuse the panel if it's still the last message, otherwise post a fresh one at the bottom
    const existing = cvcPanelMessageId ? await panelCh.messages.fetch(cvcPanelMessageId).catch(() => null) : null;
    if (existing && panelCh.lastMessageId === existing.id) cvcRefreshPanel(0);
    else { if (!existing) cvcPanelMessageId = null; cvcRepostPanel(); }
}

// ── Leave timer store ────────────────────────────────────────────────────────
// userId -> { mainTimeout, warningTimeout, channelId, textChannelId, reason, minutes }
const leaveTimers = new Map();

function cancelLeaveTimer(userId) {
    const timer = leaveTimers.get(userId);
    if (!timer) return;
    if (timer.mainTimeout) clearTimeout(timer.mainTimeout);
    if (timer.warningTimeout) clearTimeout(timer.warningTimeout);
    leaveTimers.delete(userId);
}

// Keep member name cache fresh + log mod actions
client.on('guildMemberUpdate', async (oldMember, newMember) => {
    if (!newMember.user.bot) {
        memberNameCache.set(newMember.id, newMember.displayName);
        memberCache.set(newMember.id, {
            displayName: newMember.displayName,
            avatarUrl: newMember.user.displayAvatarURL({ size: 128, extension: 'png' }),
        });
    }

    // ── Discord signal flags — quarantine if newly flagged ────────────────────
    if (!newMember.user.bot && !quarantinedUsers.has(newMember.id)) {
        const signal = discordSignalReason(newMember);
        if (signal) {
            const hadSignalBefore = discordSignalReason(oldMember);
            if (!hadSignalBefore) {
                quarantineUser(newMember.guild, newMember, signal).catch(() => {});
            }
        }
    }

    const user = newMember.user;

    // Timeout / mute detection
    const wasTimedOut = oldMember.communicationDisabledUntilTimestamp && oldMember.communicationDisabledUntilTimestamp > Date.now();
    const isTimedOut  = newMember.communicationDisabledUntilTimestamp && newMember.communicationDisabledUntilTimestamp > Date.now();
    if (!wasTimedOut && isTimedOut) {
        const entry = await getAuditEntry(newMember.guild, AuditLogEvent.MemberUpdate, user.id, 8000);
        const until = `<t:${Math.floor(newMember.communicationDisabledUntilTimestamp / 1000)}:R>`;
        await sendLog(newMember.guild, buildLogEmbed({
            color: LOG_COLORS.mute, user,
            description: `🔇 <@${user.id}> **was muted** (expires ${until})`,
            footerExtra: entry ? `Muted by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` : '',
        }));
    } else if (wasTimedOut && !isTimedOut) {
        const entry = await getAuditEntry(newMember.guild, AuditLogEvent.MemberUpdate, user.id, 8000);
        await sendLog(newMember.guild, buildLogEmbed({
            color: LOG_COLORS.join, user,
            description: `🔊 <@${user.id}> **was unmuted**`,
            footerExtra: entry ? `Unmuted by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` : '',
        }));
    }

    // Nickname change
    if (oldMember.nickname !== newMember.nickname) {
        const entry = await getAuditEntry(newMember.guild, AuditLogEvent.MemberUpdate, user.id, 8000);
        await sendLog(newMember.guild, buildLogEmbed({
            color: LOG_COLORS.nick, user,
            description: `📝 <@${user.id}> **nickname changed**`,
            fields: [
                { name: 'Before', value: oldMember.nickname || user.username, inline: true },
                { name: 'After',  value: newMember.nickname || user.username, inline: true },
            ],
            footerExtra: entry ? `Changed by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` : '',
        }));
    }

    // Roles changed
    const addedRoles   = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id) && r.name !== '@everyone');
    const removedRoles = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id) && r.name !== '@everyone');
    if (addedRoles.size > 0 || removedRoles.size > 0) {
        const fields = [];
        if (addedRoles.size > 0)   fields.push({ name: '✅ Added roles',   value: addedRoles.map(r => r.name).join('\n') });
        if (removedRoles.size > 0) fields.push({ name: '❌ Removed roles', value: removedRoles.map(r => r.name).join('\n') });
        await sendLog(newMember.guild, buildLogEmbed({
            color: LOG_COLORS.role, user,
            description: `⚔️ <@${user.id}> **roles have changed**`,
            fields,
        }));

        // VIP: detect Discord's native Twitch/YouTube integration roles being added or removed.
        // Discord assigns/removes these automatically when someone subs, upgrades, or unsubs.
        const affectedRoleIds = new Set([...addedRoles.keys(), ...removedRoles.keys()]);
        const vipRoleChanged  = [...affectedRoleIds].some(id =>
            TWITCH_SUB_ROLES.some(r => r.id === id) || YT_MEMBER_ROLES.some(r => r.id === id)
        );
        if (vipRoleChanged) await syncVipRole(newMember);

        // Manual quarantine detection — someone gave the role directly in Discord
        if (addedRoles.has(QUARANTINE_ROLE_ID) && !quarantinedUsers.has(newMember.id)) {
            const entry = await getAuditEntry(newMember.guild, AuditLogEvent.MemberRoleUpdate, newMember.id, 8000);
            const byBot = entry?.executor?.id === client.user?.id;
            if (!byBot) {
                const modName = entry?.executor?.displayName || entry?.executor?.username || 'Unknown moderator';
                quarantineUser(newMember.guild, newMember, 'Manually quarantined by moderator', modName).catch(() => {});
            }
        }

        // Manual unquarantine detection — someone removed the quarantine role directly in Discord
        if (removedRoles.has(QUARANTINE_ROLE_ID) && quarantinedUsers.has(newMember.id)) {
            const entry = await getAuditEntry(newMember.guild, AuditLogEvent.MemberRoleUpdate, newMember.id, 8000);
            const byBot = entry?.executor?.id === client.user?.id;
            if (!byBot) {
                // Mod removed role manually — restore saved roles via the helper
                const modName = entry?.executor?.displayName || entry?.executor?.username || null;
                unquarantineUser(newMember.guild, newMember, modName).catch(() => {});
            }
        }
    }

    // Boost started / ended
    const wasBoosting = !!oldMember.premiumSinceTimestamp;
    const isBoosting  = !!newMember.premiumSinceTimestamp;
    if (!wasBoosting && isBoosting) {
        await sendLog(newMember.guild, buildLogEmbed({
            color: 0xf47fff, user,
            description: `💎 <@${user.id}> **started boosting the server!**`,
        }));
        await syncVipRole(newMember);
    } else if (wasBoosting && !isBoosting) {
        await sendLog(newMember.guild, buildLogEmbed({
            color: LOG_COLORS.leave, user,
            description: `💔 <@${user.id}> **stopped boosting the server**`,
        }));
        await syncVipRole(newMember);
    }
});

client.on('voiceStateUpdate', async (oldState, newState) => {
    // ── Cancel leave timer if user manually leaves VC ────────────────────────
    if (oldState.channelId && !newState.channelId && leaveTimers.has(oldState.member?.id)) {
        cancelLeaveTimer(oldState.member.id);
    }
    const oldCh = oldState.channelId;
    const newCh = newState.channelId;

    // ── AFK: clear when user leaves voice ────────────────────────────────────
    if (oldCh && !newCh) {
        const leavingMember = oldState.member;
        if (leavingMember && !leavingMember.user.bot) {
            const afkData = afkUsers.get(leavingMember.id);
            if (afkData) {
                afkUsers.delete(leavingMember.id);
                try { await leavingMember.setNickname(afkData.originalNickname); } catch (_) {}
                console.log(`[BeastBot] AFK cleared for ${leavingMember.user.tag} (left voice)`);
            }
        }
    }

    // Handle camera/stream toggles without channel change (also mute/deafen — harmless to update)
    if (oldCh === newCh) {
        const m = newState.member || oldState.member;
        if (m && !m.user.bot && newCh) {
            const chType = (newState.channel || oldState.channel)?.type;
            voiceEnhancements.set(m.id, { camera: newState.selfVideo || false, stream: newState.selfStream || false, inStage: chType === ChannelType.GuildStageVoice });
            if (oldState.serverMute !== newState.serverMute) {
                const entry = await getAuditEntry(newState.guild, AuditLogEvent.MemberUpdate, m.id, 5000);
                await sendLog(newState.guild, buildLogEmbed({
                    color: newState.serverMute ? LOG_COLORS.mute : LOG_COLORS.join,
                    user: m.user,
                    description: newState.serverMute
                        ? `🔇 <@${m.id}> was **server muted** in \`${newState.channel.name}\``
                        : `🔊 <@${m.id}> was **server unmuted** in \`${newState.channel.name}\``,
                    footerExtra: entry ? `By: ${entry.executor?.username || 'Unknown'}` : '',
                }));
            }
            if (oldState.serverDeaf !== newState.serverDeaf) {
                const entry = await getAuditEntry(newState.guild, AuditLogEvent.MemberUpdate, m.id, 5000);
                await sendLog(newState.guild, buildLogEmbed({
                    color: newState.serverDeaf ? LOG_COLORS.mute : LOG_COLORS.join,
                    user: m.user,
                    description: newState.serverDeaf
                        ? `🙉 <@${m.id}> was **server deafened** in \`${newState.channel.name}\``
                        : `🔈 <@${m.id}> was **server undeafened** in \`${newState.channel.name}\``,
                    footerExtra: entry ? `By: ${entry.executor?.username || 'Unknown'}` : '',
                }));
            }
        }
        return;
    }

    // ── Voice time tracking ───────────────────────────────────────────────────
    const trackingMember = newState.member || oldState.member;
    if (trackingMember && !trackingMember.user.bot && botFeatures.vcTracking !== false) {
        const uid = trackingMember.id;
        // Session end: left a real channel
        if (oldCh && oldCh !== AFK_CHANNEL_ID && voiceStartTimes.has(uid)) {
            const sess = voiceStartTimes.get(uid);
            const finalData = creditVoiceTime(uid);
            voiceStartTimes.delete(uid);
            voiceEnhancements.delete(uid);
            if (finalData && sess) {
                const currentElapsed = Math.floor((Date.now() - sess.startMs) / 60000);
                const delta = currentElapsed - (sess.savedElapsed || 0);
                assignVoiceRank(trackingMember, monthlyActivityScore(uid)).catch(() => {});
            }
        }
        // Session start: joined a real channel (not AFK, not trigger, not no-XP)
        if (newCh && newCh !== AFK_CHANNEL_ID && newCh !== TEMP_VC_TRIGGER_ID && !NO_XP_VC_IDS.has(newCh)) {
            const existing = voiceMinutes.get(uid) || { total: 0, days: new Map() };
            voiceStartTimes.set(uid, {
                startMs: Date.now(),
                baseTotal: existing.total,
                baseDays: new Map(existing.days),
                savedElapsed: 0,
            });
            voiceEnhancements.set(uid, { camera: newState.selfVideo || false, stream: newState.selfStream || false, inStage: newState.channel?.type === ChannelType.GuildStageVoice });
        }
    }

    // ── Custom rooms: owner hand-off, delete-when-empty, panel refresh ───────
    await cvcOnVoiceMove(oldState, newState).catch(e => console.error('[CustomVC] voice handler failed:', e.message));

    // ── Voice channel join / leave logging ───────────────────────────────────
    if (!newState.member?.user?.bot) {
        const joined = !oldState.channelId && newState.channelId;
        const left   = oldState.channelId && !newState.channelId;
        const moved  = oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId;
        if ((joined || moved) && newState.channel) {
            await sendLog(newState.guild, buildLogEmbed({
                color: LOG_COLORS.join,
                user: newState.member.user,
                description: `📥 <@${newState.member.id}> **joined voice channel** \`${newState.channel.name}\``,
            }));
        }
        if ((left || moved) && oldState.channel) {
            await sendLog(oldState.guild, buildLogEmbed({
                color: LOG_COLORS.leave,
                user: oldState.member.user,
                description: `📤 <@${oldState.member.id}> **left voice channel** \`${oldState.channel.name}\``,
            }));
        }
    }
});

// ── Voice rank role management ────────────────────────────────────────────────

async function ensureVoiceRankRoles(guild) {
    // Look up each role by its fixed ID — never create new roles
    for (const rankDef of VOICE_RANK_ROLES) {
        const role = guild.roles.cache.get(rankDef.id);
        if (role) {
            voiceRankRoleCache.set(rankDef.name, role);
        } else {
            console.warn(`[BeastBot] Could not find role ${rankDef.name} (${rankDef.id})`);
        }
    }
    console.log(`[BeastBot] Voice rank roles ready (${voiceRankRoleCache.size}/${VOICE_RANK_ROLES.length})`);
}

// forceReset=true is used ONLY by the monthly reset — bypasses the no-demote guard
// and strips all rank roles so everyone starts the new month at Bronze I.
async function assignVoiceRank(member, xp, forceReset = false) {
    if (voiceRankRoleCache.size === 0) return;
    let targetIdx = 0;
    for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
        if (xp >= VOICE_RANK_ROLES[i].minXp) targetIdx = i;
    }

    if (!forceReset) {
        // During normal operation ranks NEVER go down — only upgrade
        let currentHighestIdx = -1;
        for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
            const r = voiceRankRoleCache.get(VOICE_RANK_ROLES[i].name);
            if (r && member.roles.cache.has(r.id) && i > currentHighestIdx) currentHighestIdx = i;
        }
        if (targetIdx <= currentHighestIdx) return; // already at or above target
    }

    const targetRank = VOICE_RANK_ROLES[targetIdx];
    const targetRole = voiceRankRoleCache.get(targetRank.name);
    if (!targetRole) return;

    if (forceReset) {
        // Monthly reset: strip ALL rank roles, then assign Bronze I
        for (const rankRole of voiceRankRoleCache.values()) {
            if (rankRole.id !== targetRole.id && member.roles.cache.has(rankRole.id)) {
                await member.roles.remove(rankRole).catch(() => {});
            }
        }
    } else {
        // Normal upgrade: only remove lower rank badges
        for (let i = 0; i < targetIdx; i++) {
            const lowerRole = voiceRankRoleCache.get(VOICE_RANK_ROLES[i].name);
            if (lowerRole && member.roles.cache.has(lowerRole.id)) {
                await member.roles.remove(lowerRole).catch(() => {});
            }
        }
    }

    if (!member.roles.cache.has(targetRole.id)) {
        await member.roles.add(targetRole).catch(e => console.error('[BeastBot] assignVoiceRank failed:', e.message));
        // Rank-up notification in bot-commands channel (skip Bronze I — reset & new joins)
        if (!forceReset && targetIdx > 0 && botFeatures.rankUpNotifications !== false) {
            try {
                const rankColors = {
                    '🥉 Bronze': 0xcd7f32, '🥈 Silver': 0xc0c0c0, '🥇 Gold': 0xffd700,
                    '💠 Platinum': 0x00bcd4, '💎 Diamond': 0x00e5ff, '🔥 Master': 0xff5722,
                    '⚔️ Grandmaster': 0x9c27b0, '👑 Apex Predator': 0xf44336,
                };
                const color = Object.entries(rankColors).find(([k]) => targetRank.name.includes(k.split(' ')[1] || k))?.[1] || 0xf59e0b;
                const notifCh = await client.channels.fetch(BUMP_CHANNEL_ID);
                await notifCh.send({
                    content: `<@${member.id}>`,
                    embeds: [{
                        title: '🎉 Rank Up!',
                        description: `**${member.displayName}** just ranked up to **${targetRank.name}**!\nKeep it up — the grind is paying off.`,
                        color,
                        timestamp: new Date().toISOString(),
                    }],
                });
            } catch (_) {}
        }
    }
    // Track achievements: highest rank ever + Apex hits (skip during reset — XP is 0)
    if (!forceReset) {
        const ach = rankAchievements.get(member.id) || { highestRankIdx: 0, apexCount: 0, hitApexThisMonth: false };
        let changed = false;
        if (targetIdx > ach.highestRankIdx) { ach.highestRankIdx = targetIdx; changed = true; }
        if (targetIdx === VOICE_RANK_ROLES.length - 1 && !ach.hitApexThisMonth) { ach.hitApexThisMonth = true; changed = true; }
        if (changed) { rankAchievements.set(member.id, ach); } // persisted via Discord backup + daily Firestore
    }
}

async function checkMonthlyReset(guild, fromStartup = false) {
    const currentMonth = new Date().toISOString().slice(0, 7);
    let stored = _cachedCurrentMonth;

    // On startup, load from Firestore once and populate the in-memory cache
    if (fromStartup) {
        try {
            const doc = await firestoreGet('botConfig', 'currentMonth');
            stored = doc?.month || null;
        } catch (_) {}
        _cachedCurrentMonth = stored;
    }

    if (stored === currentMonth) return;
    // Only wipe roles if we have a valid previous month — if stored is null (first run / migration),
    // just record the current month without resetting anyone.
    if (stored && /^\d{4}-\d{2}$/.test(stored)) {
        // Finalise Apex count for anyone who hit it this month, then reset roles to Bronze I
        try {
            const allRankIds = [...voiceRankRoleCache.values()].map(r => r.id);
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                const ach = rankAchievements.get(member.id);
                if (ach?.hitApexThisMonth) {
                    ach.apexCount++;
                    ach.hitApexThisMonth = false;
                    rankAchievements.set(member.id, ach);
                }
                if (!member.roles.cache.some(r => allRankIds.includes(r.id))) continue;
                await assignVoiceRank(member, 0, true).catch(() => {}); // forceReset — monthly wipe
            }
        } catch (e) { console.error('[BeastBot] Monthly reset role assignment failed:', e.message); }
    } else {
        console.log(`[BeastBot] No prior month stored — skipping role wipe (first run or migration)`);
    }
    await firestoreSet('botConfig', 'currentMonth', { month: currentMonth });
    _cachedCurrentMonth = currentMonth;
    console.log(`[BeastBot] Monthly reset complete — now tracking ${currentMonth}`);
}

// ── Ranks info embed ──────────────────────────────────────────────────────────

function buildRanksEmbed() {
    const rankLines = VOICE_RANK_ROLES.map(r => {
        const xp = r.minXp === 0 ? '0 XP' : `${r.minXp.toLocaleString()} XP`;
        return `${r.name} - **${xp}**`;
    }).join('\n');

    return {
        color: 0xFFD700,
        title: '🏆 TrueBeast Ranking System',
        description: 'Earn XP by being active in the server. Ranks **reset to Bronze I** on the 1st of every month, but your peak rank and Apex Predator count are tracked forever.',
        fields: [
            {
                name: '📊 Ranks & XP Thresholds',
                value: rankLines,
            },
            {
                name: '🎙️ How to Earn XP',
                value: [
                    '**Voice chat** - 1 XP per minute',
                    '**Camera on** - +1 XP per minute (2 XP/min total)',
                    '**Screen share** - +1 XP per minute (2 XP/min total)',
                    '**Camera + screen share** - +2 XP per minute (3 XP/min total)',
                    '**Messages** - 1 XP per message sent',
                    '**Reactions** - 1 XP per reaction you add (max 50/day)',
                    '*Same rules apply to stage channels.*',
                ].join('\n'),
            },
            {
                name: '🏅 Peak Rank & Apex Count',
                value: 'Your highest rank ever achieved is shown on your `/me` profile card, along with how many times you\'ve hit 👑 **Apex Predator**. These never reset.',
            },
            {
                name: '📈 Track Your Progress',
                value: 'Use `/me` or `/profile` to view your full stats card, XP bar, rank progress, peak rank, and Apex count.',
            },
        ],
        footer: { text: 'Ranks reset on the 1st of each month - good luck!' },
    };
}

// ── Leaderboard helpers ───────────────────────────────────────────────────────

function buildLeaderboardTitle(type, period) {
    const typeStr   = type === 'msg' ? 'Messages' : type === 'xp' ? 'XP' : 'Voice Chat';
    const periodStr = type === 'xp' ? 'This Month' : ({ today: 'Today', week: 'This Week', month: 'This Month', all: 'All Time' }[period]);
    return `🏆 ${typeStr} Leaderboard · ${periodStr}`;
}

const PAGE_SIZE = 10;

// CustomId scheme to avoid duplicates:
//   lbt:{type}:{period}  — type toggle buttons  (always go to page 0)
//   lbp:{type}:{period}  — period toggle buttons (always go to page 0)
//   lbn:{type}:{period}:{page} — nav (prev/next) buttons
//   lbx                  — disabled noop (page counter)
function buildLeaderboardComponents(activeType, activePeriod, page, totalPages) {
    const typeRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`lbt:xp:month`).setLabel('⭐ XP').setStyle(activeType === 'xp' ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`lbt:vc:${activePeriod}`).setLabel('🎙️ Voice Chat').setStyle(activeType === 'vc' ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`lbt:msg:${activePeriod}`).setLabel('📩 Messages').setStyle(activeType === 'msg' ? ButtonStyle.Success : ButtonStyle.Secondary),
    );
    const periodRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`lbp:${activeType}:today`).setLabel('Today').setStyle(activePeriod === 'today' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(activeType === 'xp'),
        new ButtonBuilder().setCustomId(`lbp:${activeType}:week`).setLabel('This Week').setStyle(activePeriod === 'week' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(activeType === 'xp'),
        new ButtonBuilder().setCustomId(`lbp:${activeType}:month`).setLabel('This Month').setStyle(activePeriod === 'month' || activeType === 'xp' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(activeType === 'xp'),
        new ButtonBuilder().setCustomId(`lbp:${activeType}:all`).setLabel('All Time').setStyle(activePeriod === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    );
    const navRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`lbn:${activeType}:${activePeriod}:${page - 1}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
        new ButtonBuilder().setCustomId('lbx').setLabel(`Page ${page + 1} of ${Math.max(1, totalPages)}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
        new ButtonBuilder().setCustomId(`lbn:${activeType}:${activePeriod}:${page + 1}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(page >= totalPages - 1),
        new ButtonBuilder().setCustomId('lbclose').setLabel('✕ Close').setStyle(ButtonStyle.Danger),
    );
    const infoRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('lbranks').setLabel('❓ Help').setStyle(ButtonStyle.Primary),
    );
    return [typeRow, periodRow, navRow, infoRow];
}

function buildLeaderboardEntries(type, period) {
    const entries = [];
    if (type === 'msg') {
        for (const [userId, count] of messageCounts.entries()) {
            const daysMap = messageDays.get(userId) || new Map();
            const value = getTotal(daysMap, count, period);
            if (value > 0 && memberNameCache.has(userId)) entries.push({ userId, value });
        }
    } else if (type === 'xp') {
        for (const [userId] of memberNameCache) {
            const value = monthlyActivityScore(userId);
            if (value > 0) entries.push({ userId, value });
        }
    } else {
        for (const [userId, data] of voiceMinutes.entries()) {
            const value = getTotal(data.days, data.total, period);
            if (value > 0 && memberNameCache.has(userId)) entries.push({ userId, value });
        }
    }
    entries.sort((a, b) => b.value - a.value);
    return entries;
}

function getXpRankLabel(xp) {
    let idx = 0;
    for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
        if (xp >= VOICE_RANK_ROLES[i].minXp) idx = i;
    }
    return stripEmoji(VOICE_RANK_ROLES[idx].name).trim();
}

function formatScore(value, type) {
    if (type === 'vc') return value >= 60 ? `${Math.floor(value / 60)}h ${value % 60}m` : `${value}m`;
    if (type === 'xp') return `${getXpRankLabel(value)}  ·  ${value.toLocaleString()} XP`;
    return value.toLocaleString();
}

async function loadAvatar(userId) {
    const info = memberCache.get(userId);
    const url  = info?.avatarUrl;
    try {
        if (url) return await loadImage(url);
    } catch (_) {}
    // Discord default avatar fallback (grey silhouette)
    try {
        return await loadImage(`https://cdn.discordapp.com/embed/avatars/${Number(userId) % 5}.png`);
    } catch (_) { return null; }
}

function drawCircularAvatar(ctx, img, cx, cy, r) {
    if (!img) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
}

function truncateName(ctx, name, maxWidth) {
    if (ctx.measureText(name).width <= maxWidth) return name;
    let n = name;
    while (n.length > 1 && ctx.measureText(n + '...').width > maxWidth) n = n.slice(0, -1);
    return n + '...';
}

function stripEmoji(str) {
    return str.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').replace(/\s+/g, ' ').trim();
}

// Returns 2.0 if camera+stream, 1.5 if either alone, 1.0 otherwise
function getXpMultiplier(uid) {
    const e = voiceEnhancements.get(uid) || { camera: false, stream: false, inStage: false };
    let mult = 1.0;
    if (e.camera) mult += 1.0;   // +1 XP/min for camera
    if (e.stream) mult += 1.0;   // +1 XP/min for screen share
    return mult;                  // max 3 XP/min (base + camera + stream)
}

function monthlyActivityScore(userId) {
    // Flush live session so the score always reflects current earned minutes
    if (voiceStartTimes.has(userId)) creditVoiceTime(userId);
    const vcData = voiceMinutes.get(userId)   || { total: 0, days: new Map() };
    const bData  = voiceBonusXp.get(userId)   || { total: 0, days: new Map() };
    // XP-eligible message days only (rate-limited/deduped) — NOT the raw messageDays/messageCounts
    // counter, which stays unthrottled for /rank, /profile, the leaderboard, and milestones.
    const xpDMap = xpMessageDays.get(userId)  || new Map();
    const rMap   = reactionDays.get(userId)   || new Map();
    return getTotal(vcData.days, vcData.total, 'month')
         + getTotal(bData.days, bData.total, 'month')
         + getTotal(xpDMap, 0, 'month') * MSGS_TO_MIN
         + getTotal(rMap, 0, 'month');
}

// ── Twemoji emoji image helpers ───────────────────────────────────────────────
const emojiImageCache = new Map();

function emojiToTwemojiFilename(emoji) {
    return [...emoji]
        .map(c => c.codePointAt(0).toString(16))
        .filter(cp => cp !== 'fe0f') // drop variation selector-16
        .join('-') + '.png';
}

async function loadEmojiImage(emoji) {
    if (emojiImageCache.has(emoji)) return emojiImageCache.get(emoji);
    const filename = emojiToTwemojiFilename(emoji);
    try {
        const img = await loadImage(`https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${filename}`);
        emojiImageCache.set(emoji, img);
        return img;
    } catch { emojiImageCache.set(emoji, null); return null; }
}

// Loads an emoji image for canvas rendering — handles both unicode (Twemoji) and
// custom Discord emoji (fetched from Discord CDN by ID).
async function loadEmojiImageByKey(emojiKey) {
    if (!emojiKey) return null;
    const customMatch = emojiKey.match(/^<a?:([^:]+):(\d+)>$/);
    if (customMatch) {
        const id = customMatch[2];
        const cacheKey = `discord:${id}`;
        if (emojiImageCache.has(cacheKey)) return emojiImageCache.get(cacheKey);
        try {
            const img = await loadImage(`https://cdn.discordapp.com/emojis/${id}.png`);
            emojiImageCache.set(cacheKey, img);
            return img;
        } catch { emojiImageCache.set(cacheKey, null); return null; }
    }
    return loadEmojiImage(emojiKey);
}

function extractFirstEmoji(str) {
    const m = str.match(/\p{Emoji_Presentation}|\p{Extended_Pictographic}/u);
    return m ? m[0] : null;
}

// Draw a simple crown shape above cx, with its bottom edge at bottomY
function drawCrown(ctx, cx, bottomY, size, color) {
    const w = size * 2;
    const h = size;
    const bx = cx - w / 2;
    ctx.save();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(bx, bottomY);
    ctx.lineTo(bx, bottomY - h * 0.42);
    ctx.lineTo(bx + w * 0.11, bottomY - h * 0.95);
    ctx.lineTo(bx + w * 0.28, bottomY - h * 0.48);
    ctx.lineTo(bx + w * 0.5,  bottomY - h * 1.25);  // center tallest peak
    ctx.lineTo(bx + w * 0.72, bottomY - h * 0.48);
    ctx.lineTo(bx + w * 0.89, bottomY - h * 0.95);
    ctx.lineTo(bx + w,        bottomY - h * 0.42);
    ctx.lineTo(bx + w,        bottomY);
    ctx.closePath();
    ctx.fill();
    // Gem dots on each peak tip
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    [[bx + w * 0.11, bottomY - h * 0.95], [bx + w * 0.5, bottomY - h * 1.25], [bx + w * 0.89, bottomY - h * 0.95]].forEach(([px, py]) => {
        ctx.beginPath(); ctx.arc(px, py, size * 0.14, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
}

// ── Leaderboard image ─────────────────────────────────────────────────────────

async function generateLeaderboardImage(type, period, page = 0) {
    const allEntries  = buildLeaderboardEntries(type, period);
    const totalPages  = Math.max(1, Math.ceil(allEntries.length / PAGE_SIZE));
    const safePage    = Math.max(0, Math.min(page, totalPages - 1));
    const pageEntries = allEntries.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
    const globalOffset = safePage * PAGE_SIZE;

    const W          = 1100;
    const PODIUM_H   = safePage === 0 && allEntries.length > 0 ? 430 : 0;
    const ROW_H      = 96;
    const FOOTER_H   = 70;
    const listEntries = safePage === 0 ? pageEntries.slice(3) : pageEntries;
    const H = PODIUM_H + Math.max(listEntries.length, 1) * ROW_H + FOOTER_H;

    const canvas = createCanvas(W, H);
    const ctx    = canvas.getContext('2d');

    // Background
    ctx.fillStyle = '#0d0f14';
    ctx.fillRect(0, 0, W, H);

    // Subtle top glow
    const topGlow = ctx.createLinearGradient(0, 0, 0, 120);
    topGlow.addColorStop(0, 'rgba(34,197,94,0.08)');
    topGlow.addColorStop(1, 'rgba(34,197,94,0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, W, 120);

    // No data
    if (allEntries.length === 0) {
        ctx.font = '30px Noto Sans, sans-serif';
        ctx.fillStyle = '#4b5563';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No data for this period yet.', W / 2, H / 2);
        ctx.textAlign = 'left';
        return { buffer: canvas.toBuffer('image/png'), page: 0, totalPages: 1 };
    }

    // ── Podium (page 0, top 3) ────────────────────────────────────────────────
    if (safePage === 0) {
        const podiumEntries = pageEntries.slice(0, 3);
        const slots   = [podiumEntries[1], podiumEntries[0], podiumEntries[2]];
        const colors  = ['#9ca3af', '#ffd700', '#cd7f32'];
        const labels  = ['2ND', '1ST', '3RD'];
        const radii   = [68, 86, 68];
        const posX    = [220, 550, 880];
        const offsetY = [40, 0, 40];

        const avatarImgs = await Promise.all(slots.map(e => e ? loadAvatar(e.userId) : Promise.resolve(null)));

        for (let i = 0; i < 3; i++) {
            const entry = slots[i];
            if (!entry) continue;
            const r        = radii[i];
            const x        = posX[i];
            const avatarCY = offsetY[i] + 80 + r;

            // Crown above avatar
            drawCrown(ctx, x, avatarCY - r - 8, i === 1 ? 26 : 20, colors[i]);

            // Glow ring
            ctx.save();
            ctx.shadowColor = colors[i];
            ctx.shadowBlur  = i === 1 ? 40 : 24;
            ctx.beginPath();
            ctx.arc(x, avatarCY, r + 5, 0, Math.PI * 2);
            ctx.strokeStyle = colors[i];
            ctx.lineWidth   = i === 1 ? 8 : 6;
            ctx.stroke();
            ctx.restore();

            drawCircularAvatar(ctx, avatarImgs[i], x, avatarCY, r);

            // Position badge pill
            ctx.font = `bold ${i === 1 ? 24 : 20}px Noto Sans, sans-serif`;
            const lblW = ctx.measureText(labels[i]).width + 26;
            const lblH = i === 1 ? 34 : 28;
            const lblY = avatarCY + r + 18;

            ctx.fillStyle = i === 1 ? 'rgba(255,215,0,0.18)' : i === 0 ? 'rgba(156,163,175,0.15)' : 'rgba(205,127,50,0.15)';
            ctx.beginPath(); ctx.roundRect(x - lblW / 2, lblY, lblW, lblH, lblH / 2); ctx.fill();
            ctx.strokeStyle = colors[i];
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.roundRect(x - lblW / 2, lblY, lblW, lblH, lblH / 2); ctx.stroke();
            ctx.fillStyle = colors[i];
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(labels[i], x, lblY + lblH / 2);

            // Name
            ctx.font = `bold ${i === 1 ? 30 : 26}px Noto Sans, sans-serif`;
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'top';
            ctx.fillText(truncateName(ctx, memberNameCache.get(entry.userId) || 'Unknown', 220), x, lblY + lblH + 14);

            // Score
            ctx.font = `${i === 1 ? 24 : 21}px Noto Sans, sans-serif`;
            ctx.fillStyle = '#9ca3af';
            ctx.fillText(formatScore(entry.value, type), x, lblY + lblH + 14 + (i === 1 ? 38 : 34));
        }
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        // Separator below podium
        ctx.strokeStyle = 'rgba(255,255,255,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, PODIUM_H); ctx.lineTo(W, PODIUM_H); ctx.stroke();
    }

    // ── List rows ─────────────────────────────────────────────────────────────
    const listY       = PODIUM_H;
    const listAvatars = await Promise.all(listEntries.map(e => loadAvatar(e.userId)));

    listEntries.forEach(({ userId, value }, i) => {
        const rank = globalOffset + (safePage === 0 ? i + 3 : i);
        const rowY = listY + i * ROW_H;
        const midY = rowY + ROW_H / 2;

        if (i % 2 === 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.03)';
            ctx.fillRect(0, rowY, W, ROW_H);
        }

        // Rank
        ctx.font = 'bold 28px Noto Sans, sans-serif';
        ctx.fillStyle = '#374151';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(`#${rank + 1}`, 90, midY);

        // Avatar
        if (listAvatars[i]) drawCircularAvatar(ctx, listAvatars[i], 130, midY, 32);

        // Name
        ctx.font = '34px Noto Sans, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.fillText(truncateName(ctx, memberNameCache.get(userId) || 'Unknown', 560), 182, midY);

        // Score
        ctx.font = 'bold 34px Noto Sans, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'right';
        ctx.fillText(formatScore(value, type), W - 40, midY);

        // Row divider
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(36, rowY + ROW_H); ctx.lineTo(W - 36, rowY + ROW_H); ctx.stroke();
    });

    ctx.textAlign = 'left';

    // Footer
    const footerY = H - FOOTER_H;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, footerY); ctx.lineTo(W, footerY); ctx.stroke();

    ctx.font = '22px Noto Sans, sans-serif';
    ctx.fillStyle = '#4b5563';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(`Page ${safePage + 1} of ${totalPages}`, W / 2, footerY + FOOTER_H / 2);
    ctx.textAlign = 'left';

    return { buffer: canvas.toBuffer('image/png'), page: safePage, totalPages };
}

// ── Profile card ──────────────────────────────────────────────────────────────

async function generateProfileImage(userId, guild = null) {
    const info      = memberCache.get(userId) || { displayName: 'Unknown', avatarUrl: null };
    const msgCount  = messageCounts.get(userId) || 0;
    const msgDMap   = messageDays.get(userId) || new Map();
    const vcData    = voiceMinutes.get(userId) || { total: 0, days: new Map() };
    const rxDMap    = reactionDays.get(userId) || new Map();
    const rxTotal   = [...rxDMap.values()].reduce((a, b) => a + b, 0);

    const activityScore = monthlyActivityScore(userId);

    // Read rank from the member's actual Discord roles (authoritative — never wrong due to stale XP).
    // Falls back to XP calculation only if the guild/roles aren't available.
    let rankIdx = 0;
    let rankFromRoles = false;
    if (guild && voiceRankRoleCache.size > 0) {
        const member = guild.members.cache.get(userId);
        if (member) {
            let roleIdx = -1;
            for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
                const r = voiceRankRoleCache.get(VOICE_RANK_ROLES[i].name);
                if (r && member.roles.cache.has(r.id) && i > roleIdx) roleIdx = i;
            }
            if (roleIdx >= 0) { rankIdx = roleIdx; rankFromRoles = true; }
        }
    }
    if (!rankFromRoles) {
        for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
            if (activityScore >= VOICE_RANK_ROLES[i].minXp) rankIdx = i;
        }
    }

    const currentRank = VOICE_RANK_ROLES[rankIdx];
    const nextRank    = VOICE_RANK_ROLES[rankIdx + 1] || null;
    // Clamp progress to [0, 1] — activityScore may be below currentRank.minXp if roles loaded
    // from Discord but XP data hasn't fully loaded yet (quota failure, etc.)
    const progress    = nextRank
        ? Math.min(1, Math.max(0, (activityScore - currentRank.minXp) / (nextRank.minXp - currentRank.minXp)))
        : 1;

    const W = 1100, H = 580;
    const canvas = createCanvas(W, H);
    const ctx    = canvas.getContext('2d');

    // Background
    ctx.fillStyle = '#0d0f14';
    ctx.fillRect(0, 0, W, H);

    // Subtle radial glow (top-right)
    const radGlow = ctx.createRadialGradient(W, 0, 0, W, 0, W * 0.7);
    radGlow.addColorStop(0, 'rgba(34,197,94,0.07)');
    radGlow.addColorStop(1, 'rgba(34,197,94,0)');
    ctx.fillStyle = radGlow;
    ctx.fillRect(0, 0, W, H);

    // Left accent bar (gradient)
    const barAccent = ctx.createLinearGradient(0, 0, 0, H);
    barAccent.addColorStop(0, '#4ade80');
    barAccent.addColorStop(0.5, '#22c55e');
    barAccent.addColorStop(1, '#16a34a');
    ctx.fillStyle = barAccent;
    ctx.fillRect(0, 0, 7, H);

    // Avatar
    const avatarImg = await loadAvatar(userId);
    const AR = 96, AX = 54 + AR, AY = H / 2;
    ctx.save();
    ctx.shadowColor = '#22c55e';
    ctx.shadowBlur  = 40;
    ctx.beginPath();
    ctx.arc(AX, AY, AR + 5, 0, Math.PI * 2);
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth   = 8;
    ctx.stroke();
    ctx.restore();
    drawCircularAvatar(ctx, avatarImg, AX, AY, AR);

    // Content area
    const CX = AX + AR + 48;

    // Name
    ctx.font = 'bold 58px Noto Sans, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(truncateName(ctx, info.displayName, W - CX - 36), CX, 34);

    // Rank badge (pill) — emoji drawn as Twemoji PNG image
    const rankEmoji     = extractFirstEmoji(currentRank.name);
    const rankTextClean = stripEmoji(currentRank.name);
    const EPILL = 26;
    ctx.font = 'bold 24px "Noto Sans", sans-serif';
    const emojiGap  = rankEmoji ? EPILL + 8 : 0;
    const rankPillW = emojiGap + ctx.measureText(rankTextClean).width + 36;
    const rankPillH = 38;
    const rankPillY = 108;
    ctx.fillStyle = 'rgba(34,197,94,0.15)';
    ctx.beginPath(); ctx.roundRect(CX, rankPillY, rankPillW, rankPillH, rankPillH / 2); ctx.fill();
    ctx.strokeStyle = 'rgba(34,197,94,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(CX, rankPillY, rankPillW, rankPillH, rankPillH / 2); ctx.stroke();
    ctx.fillStyle = '#4ade80';
    ctx.textBaseline = 'middle';
    let pillX = CX + 15;
    if (rankEmoji) {
        const eImg = await loadEmojiImage(rankEmoji);
        if (eImg) { ctx.drawImage(eImg, pillX, rankPillY + (rankPillH - EPILL) / 2, EPILL, EPILL); pillX += EPILL + 8; }
    }
    ctx.fillText(rankTextClean, pillX, rankPillY + rankPillH / 2);

    // Layout constants (used for Peak alignment and stats grid)
    const COL1 = 185, COL2 = 190, COL3 = 200, COL4 = 155;
    const panelW = COL1 + COL2 + COL3 + COL4; // 730 — same total width as 3-col layout

    // Peak rank + Apex count — right-aligned, vertically centred with rank pill
    const ach = rankAchievements.get(userId) || { highestRankIdx: 0, apexCount: 0, hitApexThisMonth: false };
    // If the current Discord role rank is higher than the stored peak (e.g. rankAchievements failed
    // to load due to quota, or the peak was never saved), update it now so it's never wrong.
    if (rankIdx > ach.highestRankIdx) {
        ach.highestRankIdx = rankIdx;
        rankAchievements.set(userId, ach);
    }
    // apexCount is finalised at month-end. Show +1 if they currently hold Apex Predator,
    // regardless of the hitApexThisMonth flag (which resets to false on every bot restart).
    const isCurrentlyApex = rankIdx === VOICE_RANK_ROLES.length - 1;
    const displayApexCount = ach.apexCount + (ach.hitApexThisMonth || isCurrentlyApex ? 1 : 0);
    const peakRank  = VOICE_RANK_ROLES[Math.max(ach.highestRankIdx, rankIdx)];
    const peakEmoji = extractFirstEmoji(peakRank.name);
    const peakClean = stripEmoji(peakRank.name);
    const EPEAK = 24, ECROWN = 22;
    ctx.font = '20px "Noto Sans", sans-serif';
    const apexPrefix  = '   ·   Apex ×  ';
    const apexPrefixW = ctx.measureText(apexPrefix).width;
    ctx.font = 'bold 20px "Noto Sans", sans-serif';
    const apexCountW  = ctx.measureText(String(displayApexCount)).width;
    ctx.font = '20px "Noto Sans", sans-serif';
    const peakLblW   = ctx.measureText('Peak:  ').width;
    const peakCleanW = ctx.measureText(peakClean).width;
    const peakEmojiW = peakEmoji ? EPEAK + 6 : 0;
    const totalApexW = apexPrefixW + ECROWN + 6 + apexCountW;
    let pkX = (CX + panelW) - (peakLblW + peakEmojiW + peakCleanW + totalApexW);
    const pkY = rankPillY + rankPillH / 2;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillText('Peak:  ', pkX, pkY); pkX += peakLblW;
    if (peakEmoji) {
        const peImg = await loadEmojiImage(peakEmoji);
        if (peImg) { ctx.drawImage(peImg, pkX, pkY - EPEAK / 2, EPEAK, EPEAK); pkX += EPEAK + 6; }
    }
    ctx.fillStyle = '#e5e7eb';
    ctx.fillText(peakClean, pkX, pkY); pkX += peakCleanW;
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillText(apexPrefix, pkX, pkY); pkX += apexPrefixW;
    const crownImg = await loadEmojiImage('👑');
    if (crownImg) { ctx.drawImage(crownImg, pkX, pkY - ECROWN / 2, ECROWN, ECROWN); } pkX += ECROWN + 6;
    ctx.fillStyle = '#ffd700';
    ctx.font = 'bold 20px "Noto Sans", sans-serif';
    ctx.fillText(String(displayApexCount), pkX, pkY);

    // Stats grid
    const GY   = 175;

    // Subtle stats panel bg
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.beginPath(); ctx.roundRect(CX - 16, GY - 10, panelW + 32, 280, 12); ctx.fill();

    // Column center x positions for centered layout
    const C1 = CX + COL1 / 2;
    const C2 = CX + COL1 + COL2 / 2;
    const C3 = CX + COL1 + COL2 + COL3 / 2;
    const C4 = CX + COL1 + COL2 + COL3 + COL4 / 2;

    // Column headers — all center-aligned
    ctx.font = 'bold 18px Noto Sans, sans-serif';
    ctx.fillStyle = '#4b5563';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.fillText('PERIOD',     C1, GY);
    ctx.fillText('MESSAGES',   C2, GY);
    ctx.fillText('VOICE CHAT', C3, GY);
    ctx.fillText('REACTIONS',  C4, GY);
    ctx.textAlign = 'left';

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(CX - 16, GY + 26); ctx.lineTo(CX + panelW + 16, GY + 26); ctx.stroke();

    // Pre-load per-period emoji images for the reaction column
    const EMOJI_SIZE = 26;
    const EMOJI_GAP  = 7;
    const rowEmojiImgs = await Promise.all(
        ['today', 'week', 'month', 'all'].map(p => loadEmojiImageByKey(getTopEmojiForPeriod(userId, p)))
    );

    const statRows = [
        { label: 'Today',      msg: getTotal(msgDMap, msgCount, 'today'),  vc: getTotal(vcData.days, vcData.total, 'today'),  rx: getTotal(rxDMap, rxTotal, 'today')  },
        { label: 'This Week',  msg: getTotal(msgDMap, msgCount, 'week'),   vc: getTotal(vcData.days, vcData.total, 'week'),   rx: getTotal(rxDMap, rxTotal, 'week')   },
        { label: 'This Month', msg: getTotal(msgDMap, msgCount, 'month'),  vc: getTotal(vcData.days, vcData.total, 'month'),  rx: getTotal(rxDMap, rxTotal, 'month')  },
        { label: 'All Time',   msg: getTotal(msgDMap, msgCount, 'all'),    vc: getTotal(vcData.days, vcData.total, 'all'),    rx: getTotal(rxDMap, rxTotal, 'all')    },
    ];

    statRows.forEach(({ label, msg, vc, rx }, i) => {
        const rY = GY + 38 + i * 56;
        const rxEmojiImg = rowEmojiImgs[i];

        // PERIOD label
        ctx.font = '23px Noto Sans, sans-serif';
        ctx.fillStyle = '#6b7280';
        ctx.textBaseline = 'top';
        ctx.textAlign = 'center';
        ctx.fillText(label, C1, rY);

        // MESSAGES
        ctx.font = 'bold 26px Noto Sans, sans-serif';
        ctx.fillStyle = msg > 0 ? '#ffffff' : '#374151';
        ctx.fillText(msg.toLocaleString(), C2, rY);

        // VOICE CHAT
        ctx.fillStyle = vc > 0 ? '#ffffff' : '#374151';
        ctx.fillText(formatScore(vc, 'vc'), C3, rY);

        // REACTIONS + per-period emoji — centered as a unit
        ctx.fillStyle = rx > 0 ? '#ffffff' : '#374151';
        const rxStr = rx.toLocaleString();
        if (rxEmojiImg) {
            const countW = ctx.measureText(rxStr).width;
            const totalW = countW + EMOJI_GAP + EMOJI_SIZE;
            const startX = C4 - totalW / 2;
            ctx.textAlign = 'left';
            ctx.fillText(rxStr, startX, rY);
            ctx.drawImage(rxEmojiImg, startX + countW + EMOJI_GAP, rY, EMOJI_SIZE, EMOJI_SIZE);
        } else {
            ctx.fillText(rxStr, C4, rY);
        }
    });
    ctx.textAlign = 'left'; // reset

    // Progress bar
    const barX = CX, barY = H - 72, barW = panelW, barH = 18;

    // XP this month — right-aligned above bar
    ctx.font = '19px "Noto Sans", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'right';
    ctx.fillText(`${activityScore.toLocaleString()} XP`, barX + barW, barY - 10);
    ctx.textAlign = 'left';

    // Progress bar rank labels with Twemoji images
    ctx.font = '20px "Noto Sans", sans-serif';
    ctx.fillStyle = '#6b7280';
    ctx.textBaseline = 'bottom';
    const EPROG = 22;
    let progX = barX;
    for (const [rObj, fallback] of [[currentRank, ''], [null, '→'], [nextRank || null, 'Max Rank']]) {
        if (fallback === '→') {
            ctx.fillText('  >  ', progX, barY - 10);
            progX += ctx.measureText('  >  ').width;
            continue;
        }
        const e = rObj ? extractFirstEmoji(rObj.name) : null;
        const t = rObj ? stripEmoji(rObj.name) : fallback;
        if (e) {
            const eImg = await loadEmojiImage(e);
            if (eImg) { ctx.drawImage(eImg, progX, barY - 10 - EPROG, EPROG, EPROG); progX += EPROG + 5; }
        }
        ctx.fillText(t, progX, barY - 10);
        progX += ctx.measureText(t).width;
    }

    // Track
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.roundRect(barX, barY, barW, barH, 9); ctx.fill();

    // Fill (gradient)
    if (progress > 0) {
        const fillGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        fillGrad.addColorStop(0, '#16a34a');
        fillGrad.addColorStop(1, '#4ade80');
        ctx.fillStyle = fillGrad;
        ctx.beginPath(); ctx.roundRect(barX, barY, Math.max(barH, barW * progress), barH, 9); ctx.fill();
    }

    // Percentage
    ctx.font = 'bold 20px Noto Sans, sans-serif';
    ctx.fillStyle = '#4ade80';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'right';
    ctx.fillText(nextRank ? `${Math.round(progress * 100)}%` : '100%', barX + barW, barY + barH + 8);
    ctx.textAlign = 'left';

    return canvas.toBuffer('image/png');
}

// ── Discord card canvas image ─────────────────────────────────────────────────

const CARD_BG_PRESETS = {
    teal:   ['#1a2744', '#0d3d52'],
    green:  ['#0d2e1c', '#0a4020'],
    purple: ['#1a1244', '#2d0d52'],
    orange: ['#2e1a0d', '#522d0a'],
    blue:   ['#0d1a44', '#0a2052'],
    dark:   ['#111218', '#1a1d26'],
};

function stripMd(s) {
    return s.replace(/\*\*([^*]*)\*\*/g, '$1').replace(/\*([^*]*)\*/g, '$1').replace(/~~([^~]*)~~/g, '$1');
}

function wrapTextLines(ctx, text, maxWidth, maxLines) {
    maxLines = maxLines || 4;
    if (!text || !text.trim()) return [];
    // Reliability check — Noto Sans on Alpine may return near-zero for first call
    const testW = ctx.measureText('MMMMMMMM').width;
    const useMeasure = testW > 20;
    const measure = (s) => useMeasure ? ctx.measureText(stripMd(s)).width : stripMd(s).length * 8.5;
    const paras = text.split('\n');
    const lines = [];
    for (const para of paras) {
        if (lines.length >= maxLines) break;
        if (!para.trim()) { if (lines.length > 0) lines.push(''); continue; }
        const words = para.split(' ');
        let line = '';
        for (const word of words) {
            if (!word) continue;
            const test = line ? line + ' ' + word : word;
            if (measure(test) > maxWidth && line) {
                lines.push(line); if (lines.length >= maxLines) return lines; line = word;
            } else { line = test; }
        }
        if (line) { lines.push(line); if (lines.length >= maxLines) return lines; }
    }
    return lines;
}

function parseMdSegs(text) {
    const segs = [];
    let i = 0, bold = false, italic = false, strike = false;
    while (i < text.length) {
        if (text.startsWith('**', i)) { bold = !bold; i += 2; continue; }
        if (text.startsWith('~~', i)) { strike = !strike; i += 2; continue; }
        if (text[i] === '*') { italic = !italic; i++; continue; }
        let j = i + 1;
        while (j < text.length) {
            if (text.startsWith('**', j) || text.startsWith('~~', j) || text[j] === '*') break;
            j++;
        }
        if (i < j) segs.push({ text: text.slice(i, j), bold, italic, strike });
        i = j;
    }
    return segs;
}

function drawMdLine(ctx, text, x, y, fontSize, fontFamily, alignMode) {
    if (!text) return;
    const segs = parseMdSegs(text);
    const metrics = segs.map((seg) => {
        ctx.font = `${seg.bold && seg.italic ? 'bold italic ' : seg.bold ? 'bold ' : seg.italic ? 'italic ' : ''}${fontSize}px ${fontFamily}`;
        return ctx.measureText(seg.text).width;
    });
    const totalW = metrics.reduce((a, b) => a + b, 0);
    let dx = alignMode === 'center' ? x - totalW / 2 : alignMode === 'right' ? x - totalW : x;
    const savedAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    segs.forEach((seg, idx) => {
        ctx.font = `${seg.bold && seg.italic ? 'bold italic ' : seg.bold ? 'bold ' : seg.italic ? 'italic ' : ''}${fontSize}px ${fontFamily}`;
        ctx.fillText(seg.text, dx, y);
        if (seg.strike) ctx.fillRect(dx, y + Math.round(fontSize * 0.56), metrics[idx], Math.max(1, Math.round(fontSize * 0.07)));
        dx += metrics[idx];
    });
    ctx.textAlign = savedAlign;
}

function hexToRgbaBot(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${(alpha / 100).toFixed(2)})`;
}

async function generateDiscordCard(opts) {
    if (!opts) opts = {};
    const title            = opts.title            || 'TrueBeast';
    const subtitle         = opts.subtitle         || '';
    const bodyText         = opts.bodyText         || '';
    const gradientFrom     = opts.gradientFrom     || (CARD_BG_PRESETS[opts.bgPreset || 'teal'] || CARD_BG_PRESETS.teal)[0];
    const gradientTo       = opts.gradientTo       || (CARD_BG_PRESETS[opts.bgPreset || 'teal'] || CARD_BG_PRESETS.teal)[1];
    // Per-colour alpha — fall back to legacy gradientOpacity for old cards
    const legacyOpacity    = opts.gradientOpacity !== undefined ? opts.gradientOpacity : 100;
    const gradientFromAlpha = opts.gradientFromAlpha !== undefined ? opts.gradientFromAlpha : legacyOpacity;
    const gradientToAlpha  = opts.gradientToAlpha  !== undefined ? opts.gradientToAlpha  : legacyOpacity;
    const textBgOpacity    = opts.textBgOpacity    || 0;
    const imageUrl         = opts.imageUrl         || null;
    const imagePosition    = opts.imagePosition    || 'left';
    const logoUrl          = opts.logoUrl          || null;
    const featuredImageUrl = opts.featuredImageUrl || null;
    const textAlign        = opts.textAlign        || 'left';
    const cardHeightOpt    = opts.cardHeight       || 'auto';

    const W = 680;
    const ICON_SZ = 120, ICON_PAD = 22, GAP = 16, TEXT_PAD = 24;
    const TITLE_SZ = 28, SUB_SZ = 18, BODY_SZ = 15, LINE_H = 26, BODY_LINE_H = 22;
    const FEAT_PAD = 12;
    const LOGO_SZ = 52, LOGO_MARGIN = 14;
    const FONT = 'Noto Sans, sans-serif';

    const logoReserve = logoUrl ? LOGO_SZ + LOGO_MARGIN + 8 : 0;

    let textX, textMaxW, ctxTextAlign;
    if (imagePosition === 'left') {
        textX = ICON_PAD + ICON_SZ + GAP; textMaxW = W - textX - TEXT_PAD - logoReserve; ctxTextAlign = 'left';
    } else if (imagePosition === 'right') {
        textX = TEXT_PAD; textMaxW = W - ICON_SZ - ICON_PAD - GAP - TEXT_PAD - logoReserve; ctxTextAlign = 'left';
    } else {
        ctxTextAlign = textAlign;
        textX = textAlign === 'center' ? W / 2 : TEXT_PAD;
        textMaxW = W - TEXT_PAD * 2 - logoReserve;
    }

    // Measure text for height calculation
    const tmpCanvas = createCanvas(W, 1000);
    const tmpCtx = tmpCanvas.getContext('2d');
    tmpCtx.font = `${SUB_SZ}px ${FONT}`;
    const subLines = wrapTextLines(tmpCtx, subtitle, textMaxW);
    tmpCtx.font = `${BODY_SZ}px ${FONT}`;
    const bodyLines = wrapTextLines(tmpCtx, bodyText, textMaxW, 8);

    const TITLE_H = TITLE_SZ + 10;
    const subH    = subLines.length * LINE_H;
    const bodyH   = bodyLines.length > 0 ? bodyLines.length * BODY_LINE_H + 8 : 0;
    const textContentH = TITLE_H + subH + bodyH;
    const headerH = Math.max(ICON_SZ + ICON_PAD * 2, 28 + textContentH + 28);

    // Load all images in parallel with a 5s timeout each
    const loadImageTimeout = (url) => Promise.race([
        loadImage(url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('loadImage timeout')), 5000)),
    ]);
    const tryLoad = (url) => url ? loadImageTimeout(url).catch(() => null) : Promise.resolve(null);

    const avatarUrl = imagePosition === 'left' && !imageUrl
        ? client.user.displayAvatarURL({ size: 128, extension: 'png' }) : null;
    const [featuredImg, mainImg, logoImg] = await Promise.all([
        tryLoad(featuredImageUrl),
        tryLoad(imageUrl) .then(img => img || tryLoad(avatarUrl)),
        tryLoad(logoUrl),
    ]);

    const featW = W - FEAT_PAD * 2;
    const FEAT_H = featuredImg ? Math.min(500, Math.round(featuredImg.height * featW / featuredImg.width)) : 0;

    // Card height — preset controls header area; featured image always extends below
    const heightMap = { compact: 164, standard: 220, tall: 340, banner: 500, xl: 750, xxl: 1100, giant: 1500 };
    const baseH = cardHeightOpt === 'auto'
        ? Math.max(164, headerH)
        : Math.max(heightMap[cardHeightOpt] || headerH, headerH);
    const H = baseH + (FEAT_H > 0 ? FEAT_PAD + FEAT_H + FEAT_PAD : 0);

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    // Dark base
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath(); ctx.roundRect(0, 0, W, H, 14); ctx.fill();

    // Gradient with per-colour alpha (no globalAlpha)
    const bg = ctx.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, hexToRgbaBot(gradientFrom, gradientFromAlpha));
    bg.addColorStop(1, hexToRgbaBot(gradientTo, gradientToAlpha));
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(0, 0, W, H, 14); ctx.fill();

    // Background image
    if (imagePosition === 'background' && mainImg) {
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.beginPath(); ctx.roundRect(0, 0, W, baseH, 14); ctx.clip();
        const scale = Math.max(W / mainImg.width, baseH / mainImg.height);
        ctx.drawImage(mainImg, (W - mainImg.width * scale) / 2, (baseH - mainImg.height * scale) / 2, mainImg.width * scale, mainImg.height * scale);
        ctx.restore();
        const ov = ctx.createLinearGradient(0, 0, W, 0);
        ov.addColorStop(0, hexToRgbaBot(gradientFrom, Math.min(gradientFromAlpha, 80)));
        ov.addColorStop(1, hexToRgbaBot(gradientTo, Math.min(gradientToAlpha, 80)));
        ctx.fillStyle = ov;
        ctx.beginPath(); ctx.roundRect(0, 0, W, baseH, 14); ctx.fill();
    }

    // Side icon
    if ((imagePosition === 'left' || imagePosition === 'right') && mainImg) {
        const iconX = imagePosition === 'left' ? ICON_PAD : W - ICON_PAD - ICON_SZ;
        const iconY = Math.round((headerH - ICON_SZ) / 2);
        ctx.save();
        ctx.beginPath(); ctx.roundRect(iconX, iconY, ICON_SZ, ICON_SZ, 16); ctx.clip();
        ctx.drawImage(mainImg, iconX, iconY, ICON_SZ, ICON_SZ);
        ctx.restore();
    }

    // Text bg scrim (before text, for readability on bright gradients)
    const totalTextH = TITLE_H + subH + bodyH;
    const titleY = Math.round((headerH - totalTextH) / 2);
    if (textBgOpacity > 0) {
        const SP = 10;
        const scrimX = ctxTextAlign === 'center' ? textX - textMaxW / 2 - SP : textX - SP;
        ctx.fillStyle = `rgba(0,0,0,${(textBgOpacity / 100).toFixed(2)})`;
        ctx.beginPath(); ctx.roundRect(scrimX, titleY - SP, textMaxW + SP * 2, totalTextH + SP * 2, 8); ctx.fill();
    }

    // Text
    ctx.textAlign = ctxTextAlign; ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 6;
    ctx.font = `bold ${TITLE_SZ}px ${FONT}`;
    ctx.fillText(stripMd(title), textX, titleY);
    ctx.shadowBlur = 0;

    if (subLines.length) {
        ctx.fillStyle = '#93b4ca';
        subLines.forEach(function(line, i) { drawMdLine(ctx, line, textX, titleY + TITLE_H + i * LINE_H, SUB_SZ, FONT, ctxTextAlign); });
    }
    if (bodyLines.length) {
        ctx.fillStyle = '#6b7f99';
        bodyLines.forEach(function(line, i) { drawMdLine(ctx, line, textX, titleY + TITLE_H + subH + 8 + i * BODY_LINE_H, BODY_SZ, FONT, ctxTextAlign); });
    }

    // Logo overlay (top-right, drawn AFTER text so it's always visible)
    if (logoImg) {
        const lx = W - LOGO_SZ - LOGO_MARGIN, ly = LOGO_MARGIN;
        ctx.save();
        ctx.beginPath(); ctx.roundRect(lx, ly, LOGO_SZ, LOGO_SZ, 8); ctx.clip();
        ctx.drawImage(logoImg, lx, ly, LOGO_SZ, LOGO_SZ);
        ctx.restore();
    }

    // Featured image (with side padding, rounded corners)
    if (featuredImg && FEAT_H > 0) {
        const imgY = baseH + FEAT_PAD, imgX = FEAT_PAD, imgW = W - FEAT_PAD * 2;
        ctx.save();
        ctx.beginPath(); ctx.roundRect(imgX, imgY, imgW, FEAT_H, 10); ctx.clip();
        const s = Math.max(imgW / featuredImg.width, FEAT_H / featuredImg.height);
        ctx.drawImage(featuredImg, imgX + (imgW - featuredImg.width * s) / 2, imgY + (FEAT_H - featuredImg.height * s) / 2, featuredImg.width * s, featuredImg.height * s);
        ctx.restore();
    }

    return canvas.toBuffer('image/png');
}

async function generateTestCard() {
    return generateDiscordCard({
        title: 'TrueBeast',
        subtitle: 'Game Night! Click below to join the fun.',
        gradientFrom: '#1a2744',
        gradientTo: '#0d3d52',
        imagePosition: 'left',
    });
}

// ── Discord card queue poller (Firestore → Discord) ───────────────────────────

// In-memory dedup — prevents re-posting within this session even if Firestore write fails
const processedCardIds = new Set();
let cardPollRunning = false;

async function firestoreDeleteCard(docId) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/discordCards/${docId}?key=${FIREBASE_API_KEY}`;
    try { await fetch(url, { method: 'DELETE' }); } catch (e) { console.error('[BeastBot] firestoreDeleteCard failed:', e.message); }
}

async function pollDiscordCards() {
    if (botFeatures.discordCards === false) { console.log('[BeastBot] Discord Cards disabled — skipping poll'); return; }
    if (cardPollRunning) { return; }
    cardPollRunning = true;
    try {
        // Structured query — only fetch 'pending' cards (avoids reading all sent/failed docs)
        const queryUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents:runQuery?key=${FIREBASE_API_KEY}`;
        const res = await fetch(queryUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ structuredQuery: {
                from: [{ collectionId: 'discordCards' }],
                where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'pending' } } },
                limit: 10,
            }}),
        });
        if (!res.ok) { console.error('[BeastBot] pollDiscordCards: Firestore query failed HTTP', res.status); return; }
        const rows = await res.json();
        const docs = rows.map(r => r.document).filter(Boolean);
        if (docs.length) console.log(`[BeastBot] pollDiscordCards: ${docs.length} pending card(s) found`);
        for (const doc of docs) {
            const f = doc.fields || {};
            const docId = doc.name.split('/').pop();
            const status = f.status?.stringValue;

            if (processedCardIds.has(docId)) continue;
            if (status !== 'pending') continue;

            // Mark in-session dedup immediately (prevents double-send if poll overlaps)
            processedCardIds.add(docId);
            console.log(`[BeastBot] Processing card ${docId}...`);

            const title            = f.title?.stringValue            || 'TrueBeast';
            const subtitle         = f.subtitle?.stringValue         || '';
            const bodyText         = f.bodyText?.stringValue         || '';
            const gradientFrom     = f.gradientFrom?.stringValue     || '';
            const gradientTo       = f.gradientTo?.stringValue       || '';
            const bgPreset         = f.bgPreset?.stringValue         || 'teal';
            // Per-colour alpha (new) with fallback to legacy gradientOpacity
            const legacyOpacity    = f.gradientOpacity?.integerValue !== undefined
                ? Number(f.gradientOpacity.integerValue)
                : (f.gradientOpacity?.doubleValue !== undefined ? Number(f.gradientOpacity.doubleValue) : 100);
            const gradientFromAlpha = f.gradientFromAlpha?.integerValue !== undefined
                ? Number(f.gradientFromAlpha.integerValue)
                : (f.gradientFromAlpha?.doubleValue !== undefined ? Number(f.gradientFromAlpha.doubleValue) : legacyOpacity);
            const gradientToAlpha  = f.gradientToAlpha?.integerValue !== undefined
                ? Number(f.gradientToAlpha.integerValue)
                : (f.gradientToAlpha?.doubleValue !== undefined ? Number(f.gradientToAlpha.doubleValue) : legacyOpacity);
            const textBgOpacity    = f.textBgOpacity?.integerValue !== undefined
                ? Number(f.textBgOpacity.integerValue)
                : (f.textBgOpacity?.doubleValue !== undefined ? Number(f.textBgOpacity.doubleValue) : 0);
            const imageUrl         = f.imageUrl?.stringValue         || null;
            const imagePosition    = f.imagePosition?.stringValue    || 'left';
            const logoUrl          = f.logoUrl?.stringValue          || null;
            const featuredImageUrl = f.featuredImageUrl?.stringValue || null;
            const textAlign        = f.textAlign?.stringValue        || 'left';
            const cardHeight       = f.cardHeight?.stringValue       || 'auto';
            const channelId        = f.channelId?.stringValue;
            const componentsJson   = f.componentsJson?.stringValue   || '';
            const buttonLabel      = f.buttonLabel?.stringValue      || '';
            const buttonUrl        = f.buttonUrl?.stringValue        || '';
            const buttonEmoji      = f.buttonEmoji?.stringValue      || '';
            const reactionsRaw     = f.reactions?.arrayValue?.values || [];
            const reactions        = reactionsRaw.map(function(v) { return v.stringValue; }).filter(Boolean);
            if (!channelId) continue;

            try {
                await Promise.race([
                    (async () => {
                const buffer = await generateDiscordCard({ title, subtitle, bodyText, gradientFrom, gradientTo, bgPreset, gradientFromAlpha, gradientToAlpha, textBgOpacity, imageUrl, imagePosition, logoUrl, featuredImageUrl, textAlign, cardHeight });
                const attachment = new AttachmentBuilder(buffer, { name: 'card.png' });
                const channel = await client.channels.fetch(channelId);
                const msgOptions = { files: [attachment] };

                // Build Discord components from componentsJson or legacy single-button
                const discordRows = [];
                if (componentsJson) {
                    try {
                        const rows = JSON.parse(componentsJson);
                        for (const row of rows) {
                            const btns = row.filter(function(b) { return b.url && (b.label || b.emoji); }).map(function(b) {
                                let btn = new ButtonBuilder().setURL(b.url).setStyle(ButtonStyle.Link);
                                if (b.label) btn = btn.setLabel(b.label);
                                if (b.emoji) {
                                    const m = b.emoji.match(/(?:(.+):)?(\d{15,})$/);
                                    if (m) btn = btn.setEmoji({ name: m[1] || '_', id: m[2] });
                                    else btn = btn.setEmoji(b.emoji);
                                }
                                return btn;
                            });
                            if (btns.length) discordRows.push(new ActionRowBuilder().addComponents(...btns));
                        }
                    } catch (_) {}
                } else if (buttonLabel && buttonUrl) {
                    let btn = new ButtonBuilder().setURL(buttonUrl).setStyle(ButtonStyle.Link).setLabel(buttonLabel);
                    if (buttonEmoji) {
                        const m = buttonEmoji.match(/(?:(.+):)?(\d{15,})$/);
                        if (m) btn = btn.setEmoji({ name: m[1] || '_', id: m[2] });
                        else btn = btn.setEmoji(buttonEmoji);
                    }
                    discordRows.push(new ActionRowBuilder().addComponents(btn));
                }
                if (discordRows.length) msgOptions.components = discordRows;

                const postedMsg = await channel.send(msgOptions);
                for (let ri = 0; ri < reactions.length; ri++) {
                    try { await postedMsg.react(reactions[ri]); } catch (_) {}
                }
                // Delete from Firestore after successful post — keeps collection empty = zero reads on next poll
                await firestoreDeleteCard(docId);
                console.log(`[BeastBot] Discord card posted to ${channelId}: "${title}"`);
                    })(),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('Card processing timed out after 30s')), 30000)),
                ]);
            } catch (e) {
                console.error('[BeastBot] Failed to post Discord card:', e.stack || e.message);
                processedCardIds.delete(docId); // allow retry on next restart
                await firestoreDeleteCard(docId); // remove failed card too — prevents stuck docs burning reads
            }
        }
    } catch (e) {
        console.error('[BeastBot] pollDiscordCards error:', e.stack || e.message);
    } finally {
        cardPollRunning = false;
    }
}


// ── Announcement Drafts (approval queue) ──────────────────────────────────────
// Collection: `announceDrafts` (Firestore, same public-write pattern as `discordCards`).
// Any code — this bot, the website admin dashboard, or a future webhook — can queue a
// draft by creating a doc with status: 'pending' and a `promptText` describing what the
// announcement should say. This bot drafts the copy with Claude, generates a matching
// banner image, picks context-appropriate link buttons, and posts a preview with
// Approve / Request Changes / Discard buttons to #testing — only posting to the real
// target channel once approved. "Request Changes" opens a modal — whatever's typed there
// is sent back to Claude along with the current draft to produce a full revision (copy,
// image, and buttons), looping until approved or discarded.
//
// Doc shape (all fields are strings unless noted):
//   status            'pending' | 'awaiting_approval' | 'posted' | 'rejected' | 'failed'
//   source            'manual' | 'event' | 'schedule'
//   sourceDetail      human-readable description of what triggered this draft
//   promptText        what the announcement should be about (used for the first draft)
//   title / bodyText  drafted copy (set once Claude has drafted it)
//   targetChannelId   channel to post the final announcement to
//   requestedBy       Discord user ID, or 'website' / 'schedule'
//   imageUrl          auto-generated banner image (Pollinations.ai, from the drafted title) — media gallery above the text
//   buttonsJson       auto-picked link buttons (JSON array of { label, url }) — see buildAutoAnnounceButtons
//   testingMessageId  message ID of the preview in #testing
//   postedMessageId   message ID of the final announcement, once posted
//   historyJson       JSON array of { role, text, ts, by } — change-request log
//   createdAt / updatedAt  ISO timestamps
//
// To queue a draft from outside the bot (e.g. a site event), create a doc at
// announceDrafts/<id> with: { id, status: 'pending', source: 'event', sourceDetail,
// promptText, targetChannelId, requestedBy, historyJson: '[]', createdAt, updatedAt }.
// This bot's 20s poll picks it up from there, drafts it, generates the image/buttons, and
// posts the preview.
//
// When a draft is approved, the bot also reacts to the posted message with 13 random
// custom emoji pulled from the server's own emoji list (see addRandomGuildReactions) —
// matches the look of hand-built announcements without needing the drafter to pick any.

const processedAnnounceDraftIds = new Set();

async function firestoreRunQuery(collectionId, whereField, whereValue, limit = 10) {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents:runQuery?key=${FIREBASE_API_KEY}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId }],
            where: { fieldFilter: { field: { fieldPath: whereField }, op: 'EQUAL', value: { stringValue: whereValue } } },
            limit,
        }}),
    });
    if (!res.ok) throw new Error(`Firestore query on ${collectionId} failed: HTTP ${res.status}`);
    const rows = await res.json();
    return rows.map(r => r.document).filter(Boolean);
}

function decodeFirestoreFields(fields) {
    const out = {};
    for (const [k, v] of Object.entries(fields || {})) {
        out[k] = v.integerValue !== undefined ? Number(v.integerValue) : (v.stringValue ?? '');
    }
    return out;
}

async function getAnnounceDraft(id) {
    return firestoreGet('announceDrafts', id);
}

async function saveAnnounceDraft(id, fields) {
    // firestoreSet PATCHes the whole doc with no update mask — always pass every field,
    // and strip undefined/null so we never write the literal string "undefined".
    const clean = {};
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) clean[k] = v;
    return firestoreSet('announceDrafts', id, clean);
}

// Shared body: optional banner image, the title/body text, optional link buttons.
// Used for the real posted announcement, the #testing preview, and the post-decision footer.
function buildAnnounceBodyBlocks({ title, bodyText, imageUrl, buttonsJson }) {
    const blocks = [];
    if (imageUrl) {
        blocks.push({ type: 12, items: [ { media: { url: imageUrl } } ] });
        blocks.push({ type: 14, divider: true, spacing: 1 });
    }
    blocks.push({ type: 10, content: title ? `## ${title}\n\n${bodyText || ''}` : (bodyText || '_(empty)_') });
    let buttons = [];
    try { buttons = JSON.parse(buttonsJson || '[]'); } catch (_) { /* ignore malformed JSON */ }
    if (Array.isArray(buttons) && buttons.length) {
        blocks.push({ type: 14, divider: true, spacing: 1 });
        blocks.push({ type: 1, components: buttons.slice(0, 5).map(b => ({ type: 2, style: 5, label: b.label, url: b.url })) });
    }
    return blocks;
}

function buildAnnouncePayload(title, body, { accentColor = 0x5865f2, imageUrl, buttonsJson } = {}) {
    return {
        flags: 32768, // IS_COMPONENTS_V2
        components: [
            { type: 17, accent_color: accentColor, components: buildAnnounceBodyBlocks({ title, bodyText: body, imageUrl, buttonsJson }) },
        ],
    };
}

// Static links for the auto-button detection below — same URLs as SITE_CONFIG.social on the website.
const ANNOUNCE_TWITCH_URL = 'https://www.twitch.tv/realtruebeast';
const ANNOUNCE_YOUTUBE_URL = 'https://www.youtube.com/@RealTrueBeast';

// Picks link buttons based on the tags Claude classified the draft with (see draftAnnouncementText).
// Game night → the 🍀│Public voice channel; movie night → the 🎬│Movie Night stage — found by
// type + name match so this keeps working if either channel gets renamed slightly.
function buildAutoAnnounceButtons(tags, guild) {
    const buttons = [];
    if (tags.includes('twitch')) buttons.push({ label: '🟣 Watch on Twitch', url: ANNOUNCE_TWITCH_URL });
    if (tags.includes('youtube')) buttons.push({ label: '🔴 Watch on YouTube', url: ANNOUNCE_YOUTUBE_URL });
    if (guild) {
        if (tags.includes('game_night')) {
            const vc = guild.channels.cache.find(c => c.type === ChannelType.GuildVoice && c.name.toLowerCase().includes('public'));
            if (vc) buttons.push({ label: '🎮 Join Voice Chat', url: `https://discord.com/channels/${guild.id}/${vc.id}` });
        }
        if (tags.includes('movie_night')) {
            const stage = guild.channels.cache.find(c => c.type === ChannelType.GuildStageVoice && c.name.toLowerCase().includes('movie'));
            if (stage) buttons.push({ label: '🎬 Join Movie Night', url: `https://discord.com/channels/${guild.id}/${stage.id}` });
        }
    }
    return buttons.slice(0, 5);
}

function simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(hash);
}

// Generates a banner image for an announcement via Pollinations.ai (free, no API key —
// see conversation with Kiernen: ChatGPT Plus doesn't cover API image generation, and this
// avoids per-image billing entirely). Returns a directly-embeddable image URL, or '' if the
// service doesn't respond in time — callers should treat that as "no image", not a hard failure.
async function generateAnnounceImageUrl(basis) {
    const prompt = `Vibrant digital art banner for a Discord gaming community announcement, no text, no words, no letters, no logos: ${basis}`.slice(0, 500);
    const seed = simpleHash(basis);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=576&seed=${seed}&nologo=true`;
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 25000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);
        if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) throw new Error(`bad response: ${res.status}`);
        await res.arrayBuffer(); // drain body; we only needed to confirm generation succeeded
        return url;
    } catch (e) {
        console.error('[BeastBot] generateAnnounceImageUrl failed:', e.message);
        return '';
    }
}

function buildAnnouncePreviewPayload(draft) {
    const header = {
        type: 17,
        accent_color: 0xf4c430,
        components: [ { type: 10, content:
            `📋 **DRAFT — awaiting approval**\n` +
            `**Source:** ${draft.sourceDetail || draft.source}\n` +
            `**Target:** <#${draft.targetChannelId}>` } ],
    };
    const preview = { type: 17, accent_color: 0x5865f2, components: buildAnnounceBodyBlocks(draft) };
    const buttons = { type: 1, components: [
        { type: 2, style: 3, label: '✅ Approve & Post', custom_id: `annapprove:${draft.id}` },
        { type: 2, style: 2, label: '✏️ Request Changes', custom_id: `annedit:${draft.id}` },
        { type: 2, style: 4, label: '🗑️ Discard', custom_id: `annreject:${draft.id}` },
    ]};
    return { flags: 32768, components: [ header, preview, buttons ] };
}

// Reacts to a posted announcement with random custom emoji from the server's own emoji
// list, mirroring the look of hand-built announcements. Skips silently if the guild has
// no custom emoji or a reaction add fails (rate limits, missing perms, etc).
async function addRandomGuildReactions(channelId, messageId, guild, count = 13) {
    if (!guild) return;
    try {
        const emojis = guild.emojis.cache.filter(e => e.available).map(e => e.identifier);
        if (!emojis.length) return;
        const picks = emojis.sort(() => Math.random() - 0.5).slice(0, Math.min(count, emojis.length));
        for (const identifier of picks) {
            try {
                await fetch(`https://discord.com/api/v10/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(identifier)}/@me`, {
                    method: 'PUT',
                    headers: { Authorization: `Bot ${TOKEN}` },
                });
            } catch (_) { /* skip individual failures */ }
            await new Promise(r => setTimeout(r, 300)); // stay well under the reaction rate limit
        }
    } catch (e) {
        console.error('[BeastBot] addRandomGuildReactions failed:', e.message);
    }
}

async function draftAnnouncementText({ promptText, priorTitle, priorBody, changeRequest }) {
    const system = `You write Discord announcement copy for TrueBeast, a gaming community server. Voice: punchy, upbeat, a little playful — never corporate. Use Discord markdown (bold with **, bullet lists with -, sparing emoji). Keep it tight: a short title and a body of 1-4 short paragraphs or a short bullet list.

Also classify the announcement with zero or more tags from this exact list, comma-separated (only tag ones that clearly apply — most announcements need none of these):
- twitch — announcement is about a Twitch livestream
- youtube — announcement is about a YouTube livestream or premiere
- game_night — announcement is about a game night / voice-chat hangout event
- movie_night — announcement is about a movie night event

Return ONLY in this exact format, nothing else:
TITLE: <title text, no markdown>
BODY:
<body text, markdown allowed>
TAGS: <comma-separated tags from the list above, or "none">`;

    const userParts = [];
    if (priorBody) {
        userParts.push(`Current draft:\nTITLE: ${priorTitle || ''}\nBODY:\n${priorBody}`);
        userParts.push(`Requested change: ${changeRequest}`);
    } else {
        userParts.push(`Write an announcement about: ${promptText}`);
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
        },
        body: anthropicBody({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 500,
            system,
            messages: [{ role: 'user', content: userParts.join('\n\n') }],
        }),
    });
    if (!res.ok) throw new Error(`Anthropic API error: HTTP ${res.status}`);
    const data = await res.json();
    const text = data.content?.[0]?.text?.trim() || '';
    const m = text.match(/TITLE:\s*(.*?)\s*BODY:\s*([\s\S]*?)\s*TAGS:\s*(.*?)\s*$/i);
    if (!m) return { title: priorTitle || 'Announcement', body: text || priorBody || '', tags: [] };
    const tags = m[3].toLowerCase() === 'none' ? [] : m[3].split(',').map(t => t.trim()).filter(Boolean);
    return { title: m[1].trim(), body: m[2].trim(), tags };
}

// Runs the full draft pipeline: copy + tags from Claude, a matching banner image, and
// tag-driven link buttons. Shared by the initial draft (pollAnnounceDrafts, /announce-draft)
// and every "Request Changes" revision (handleAnnounceEditModal) so both stay in sync.
async function composeAnnounceDraftFields({ promptText, priorTitle, priorBody, changeRequest, guild }) {
    const { title, body, tags } = await draftAnnouncementText({ promptText, priorTitle, priorBody, changeRequest });
    const imageUrl = await generateAnnounceImageUrl(title || promptText || priorTitle || 'community announcement');
    const buttons = buildAutoAnnounceButtons(tags, guild);
    return { title, bodyText: body, imageUrl, buttonsJson: JSON.stringify(buttons) };
}

async function postAnnounceDraftPreview(draft) {
    const payload = buildAnnouncePreviewPayload(draft);
    const res = await fetch(`https://discord.com/api/v10/channels/${ANNOUNCE_TESTING_CHANNEL_ID}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bot ${TOKEN}` },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Failed to post preview: ${JSON.stringify(data)}`);
    return data.id;
}

async function updateAnnounceDraftPreview(draft) {
    const payload = buildAnnouncePreviewPayload(draft);
    const res = await fetch(`https://discord.com/api/v10/channels/${ANNOUNCE_TESTING_CHANNEL_ID}/messages/${draft.testingMessageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bot ${TOKEN}` },
        body: JSON.stringify(payload),
    });
    if (!res.ok) console.error('[BeastBot] updateAnnounceDraftPreview failed:', await res.text());
}

async function pollAnnounceDrafts() {
    if (botFeatures.announceDrafts === false) return;
    try {
        const docs = await firestoreRunQuery('announceDrafts', 'status', 'pending', 5);
        for (const doc of docs) {
            const id = doc.name.split('/').pop();
            if (processedAnnounceDraftIds.has(id)) continue;
            processedAnnounceDraftIds.add(id);
            const f = decodeFirestoreFields(doc.fields);
            console.log(`[BeastBot] Drafting announcement ${id} (${f.source}: ${f.sourceDetail || ''})`);
            try {
                const guild = client.guilds.cache.first();
                const fields = await composeAnnounceDraftFields({ promptText: f.promptText, guild });
                const draft = { ...f, id, ...fields, status: 'awaiting_approval', updatedAt: new Date().toISOString() };
                const messageId = await postAnnounceDraftPreview(draft);
                draft.testingMessageId = messageId;
                await saveAnnounceDraft(id, draft);
            } catch (e) {
                console.error(`[BeastBot] Failed to draft announcement ${id}:`, e.message);
                await saveAnnounceDraft(id, { ...f, id, status: 'failed', updatedAt: new Date().toISOString() });
            }
        }
    } catch (e) {
        console.error('[BeastBot] pollAnnounceDrafts error:', e.message);
    }
}

// Simple recurring-announcement schedule. Config lives in botConfig/announceSchedule as
// `entriesJson` — a JSON array of { id, label, dayOfWeek (0-6, Sun=0), hour (0-23, UTC),
// promptText, targetChannelId, lastFiredKey }. Image + buttons are auto-generated same as
// any other draft. No dashboard UI yet for editing this list — write to that Firestore doc
// directly (or ask Claude to add/update entries) until one exists.
async function checkAnnounceSchedule() {
    if (botFeatures.announceDrafts === false) return;
    try {
        const cfg = await firestoreGet('botConfig', 'announceSchedule');
        if (!cfg?.entriesJson) return;
        let entries;
        try { entries = JSON.parse(cfg.entriesJson); } catch (_) { return; }
        if (!Array.isArray(entries) || !entries.length) return;
        const now = new Date();
        const jan1 = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
        const week = Math.ceil((((now - jan1) / 86400000) + jan1.getUTCDay() + 1) / 7);
        const fireKey = `${now.getUTCFullYear()}-W${week}`;
        let changed = false;
        for (const entry of entries) {
            if (now.getUTCDay() !== entry.dayOfWeek || now.getUTCHours() !== entry.hour) continue;
            if (entry.lastFiredKey === fireKey) continue;
            const id = `ad-sched-${entry.id}-${Date.now()}`;
            await saveAnnounceDraft(id, {
                id, status: 'pending', source: 'schedule', sourceDetail: entry.label || entry.id,
                promptText: entry.promptText, targetChannelId: entry.targetChannelId, requestedBy: 'schedule',
                historyJson: '[]', createdAt: now.toISOString(), updatedAt: now.toISOString(),
            });
            entry.lastFiredKey = fireKey;
            changed = true;
            console.log(`[BeastBot] Scheduled announcement fired: ${entry.label || entry.id}`);
        }
        if (changed) await firestoreSet('botConfig', 'announceSchedule', { entriesJson: JSON.stringify(entries) });
    } catch (e) {
        console.error('[BeastBot] checkAnnounceSchedule error:', e.message);
    }
}

function isAnnounceApprover(interaction) {
    return interaction.user.id === OWNER_DISCORD_ID || !!interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
}

async function handleAnnounceApprove(interaction) {
    const id = interaction.customId.split(':')[1];
    if (!isAnnounceApprover(interaction)) return interaction.reply({ content: '❌ Owner/Mod only.', flags: 64 });
    await interaction.deferUpdate();
    const f = await getAnnounceDraft(id);
    if (!f) return;
    try {
        const payload = buildAnnouncePayload(f.title, f.bodyText, { imageUrl: f.imageUrl, buttonsJson: f.buttonsJson });
        const res = await fetch(`https://discord.com/api/v10/channels/${f.targetChannelId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bot ${TOKEN}` },
            body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(JSON.stringify(data));
        await addRandomGuildReactions(f.targetChannelId, data.id, interaction.guild);
        await saveAnnounceDraft(id, { ...f, id, status: 'posted', postedMessageId: data.id, updatedAt: new Date().toISOString() });
        const footer = { type: 17, accent_color: 0x3ba55d, components: [ { type: 10, content: `✅ **Approved & posted** to <#${f.targetChannelId}> by <@${interaction.user.id}>` } ] };
        const preview = { type: 17, accent_color: 0x5865f2, components: buildAnnounceBodyBlocks(f) };
        await fetch(`https://discord.com/api/v10/channels/${ANNOUNCE_TESTING_CHANNEL_ID}/messages/${f.testingMessageId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bot ${TOKEN}` },
            body: JSON.stringify({ flags: 32768, components: [ footer, preview ] }),
        });
    } catch (e) {
        console.error('[BeastBot] handleAnnounceApprove failed:', e.message);
        await interaction.followUp({ content: `❌ Failed to post: ${e.message}`, flags: 64 });
    }
}

async function handleAnnounceReject(interaction) {
    const id = interaction.customId.split(':')[1];
    if (!isAnnounceApprover(interaction)) return interaction.reply({ content: '❌ Owner/Mod only.', flags: 64 });
    await interaction.deferUpdate();
    const f = await getAnnounceDraft(id);
    if (!f) return;
    await saveAnnounceDraft(id, { ...f, id, status: 'rejected', updatedAt: new Date().toISOString() });
    const footer = { type: 17, accent_color: 0xed4245, components: [ { type: 10, content: `🗑️ **Discarded** by <@${interaction.user.id}>` } ] };
    const preview = { type: 17, accent_color: 0x5865f2, components: buildAnnounceBodyBlocks(f) };
    await fetch(`https://discord.com/api/v10/channels/${ANNOUNCE_TESTING_CHANNEL_ID}/messages/${f.testingMessageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bot ${TOKEN}` },
        body: JSON.stringify({ flags: 32768, components: [ footer, preview ] }),
    });
}

async function handleAnnounceEditButton(interaction) {
    const id = interaction.customId.split(':')[1];
    if (!isAnnounceApprover(interaction)) return interaction.reply({ content: '❌ Owner/Mod only.', flags: 64 });
    const modal = new ModalBuilder().setCustomId(`annedit_modal:${id}`).setTitle('Request changes');
    const input = new TextInputBuilder()
        .setCustomId('changes')
        .setLabel('What should change?')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('e.g. "make it shorter and mention the 20% discount code BEAST20"')
        .setRequired(true)
        .setMaxLength(1000);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function handleAnnounceEditModal(interaction) {
    const id = interaction.customId.split(':')[1];
    if (!isAnnounceApprover(interaction)) return interaction.reply({ content: '❌ Owner/Mod only.', flags: 64 });
    await interaction.deferReply({ flags: 64 });
    const changeRequest = interaction.fields.getTextInputValue('changes');
    const f = await getAnnounceDraft(id);
    if (!f) return interaction.editReply({ content: '❌ Draft not found (may have expired).' });
    try {
        const fields = await composeAnnounceDraftFields({ priorTitle: f.title, priorBody: f.bodyText, changeRequest, guild: interaction.guild });
        let history = [];
        try { history = JSON.parse(f.historyJson || '[]'); } catch (_) {}
        history.push({ role: 'request', text: changeRequest, ts: Date.now(), by: interaction.user.tag });
        const updated = { ...f, id, ...fields, historyJson: JSON.stringify(history).slice(0, 100000), updatedAt: new Date().toISOString() };
        await saveAnnounceDraft(id, updated);
        await updateAnnounceDraftPreview(updated);
        await interaction.editReply({ content: '✅ Updated the draft above.' });
    } catch (e) {
        console.error('[BeastBot] handleAnnounceEditModal failed:', e.message);
        await interaction.editReply({ content: `❌ Failed to regenerate: ${e.message}` });
    }
}

// ── Bot Ready ─────────────────────────────────────────────────────────────────

client.once('clientReady', async () => {
    console.log(`[BeastBot] ✅  Logged in as ${client.user.tag}`);
    console.log(`[BeastBot] Monitoring channel(s): ${CHANNEL_IDS.join(', ')}`);
    console.log(`[BeastBot] Steam: ${STEAM_API_KEY ? 'enabled' : 'no API key yet'}`);
    // Log restart to logs channel
    try {
        const logCh = await client.channels.fetch(LOG_CHANNEL_ID);
        await logCh.send(`🔄 **Beast Bot restarted** — ${new Date().toUTCString()}\nReason: deployment update`);
    } catch (_) {}

    // ── Load state: Discord backup → daily snapshot → Firestore → fresh ─────
    const stateSource = await loadState();
    console.log(`[BeastBot] State loaded from: ${stateSource}`);

    // Voice streaks — restored from the main backup or its Firestore mirror, whichever is newer
    await initStreaks({
        client,
        getGuild:         () => client.guilds.cache.first(),
        getActiveUserIds: () => [...voiceStartTimes.keys()],
        firestoreGet,
        firestoreSet,
        isModerator,
        isVip:            (uid) => !!client.guilds.cache.first()?.members.cache.get(uid)?.roles.cache.has(VIP_ROLE_ID),
        isEnabled:       () => botFeatures.voiceStreaks !== false && botFeatures.vcTracking !== false,
    }, _loadedBackupMeta.voiceStreaks, _loadedBackupMeta.savedAt).catch(e => console.error('[Streaks] init failed:', e.message));

    // One-time wall of shame restore — seed historical data if nothing loaded
    if (countingState.record === 0 && countingState.wallOfShame.length === 0) {
        console.log('[BeastBot] Seeding wall of shame from historical data...');
        countingState.record = 343;
        countingState.wallOfShame = [
            { userId: '753575707329822850', highest: 343 }, // Ammar
            { userId: '392450364340830208', highest: 304 }, // TrueBeast
            { userId: '712687124293615658', highest: 282 }, // anetaspageta98
            { userId: '803881574587957258', highest: 55  }, // Tom
            { userId: '518420185913229314', highest: 52  }, // MarsKooty
        ];
        console.log(`[BeastBot] ✅ Wall of shame seeded: record=${countingState.record}, ${countingState.wallOfShame.length} entries`);
    }

    // Set up voice rank roles and monthly reset
    const guild = client.guilds.cache.first();
    if (guild) {
        // Single member fetch at startup — everything reuses guild.members.cache from here
        try {
            await guild.members.fetch();
            for (const [id, member] of guild.members.cache) {
                if (!member.user.bot) {
                    memberNameCache.set(id, member.displayName);
                    memberCache.set(id, {
                        displayName: member.displayName,
                        avatarUrl: member.user.displayAvatarURL({ size: 128, extension: 'png' }),
                    });
                }
            }
            console.log(`[BeastBot] Cached ${memberNameCache.size} member display names`);
        } catch (e) { console.error('[BeastBot] Member cache fetch failed:', e.message); }

        // VIP backfill — runs once on every startup to catch anyone whose qualifying roles
        // changed while the bot was offline, or who had roles before this feature shipped.
        setTimeout(async () => {
            let synced = 0;
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                const qualifies = memberHasVipQualification(member);
                const hasVip    = member.roles.cache.has(VIP_ROLE_ID);
                if (qualifies !== hasVip) {
                    await syncVipRole(member);
                    synced++;
                    await new Promise(r => setTimeout(r, 300)); // avoid rate limits
                }
            }
            if (synced > 0) console.log(`[VIP] Startup backfill: synced ${synced} member(s)`);
        }, 5000);

        // Quarantine signal scan — check all existing members for Discord's signal flags
        setTimeout(async () => {
            let flagged = 0;
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                if (quarantinedUsers.has(member.id)) continue;
                if (member.roles.cache.has(QUARANTINE_ROLE_ID)) continue; // already quarantined
                const signal = discordSignalReason(member);
                if (signal) {
                    await quarantineUser(guild, member, signal).catch(() => {});
                    flagged++;
                    await new Promise(r => setTimeout(r, 500)); // avoid rate limits
                }
            }
            console.log(`[BeastBot] 🔍 Startup signal scan complete — ${flagged} member(s) quarantined`);
        }, 8000);

        await ensureVoiceRankRoles(guild).catch(e => console.error('[BeastBot] ensureVoiceRankRoles failed:', e.message));
        await checkMonthlyReset(guild, true).catch(e => console.error('[BeastBot] checkMonthlyReset failed:', e.message));


        // Assign correct voice rank to every member based on monthly activity score
        try {
            let assigned = 0;
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                await assignVoiceRank(member, monthlyActivityScore(member.id)).catch(() => {});
                assigned++;
            }
            console.log(`[BeastBot] Startup role sync complete for ${assigned} members`);
        } catch (e) { console.error('[BeastBot] Startup role sync failed:', e.message); }

        // Self-heal rankAchievements from current Discord roles.
        // If a member has a rank role higher than what's stored (e.g. data was wiped),
        // update the stored peak to match their current role — no manual data entry needed.
        try {
            let healed = 0;
            const rankRoleIds = VOICE_RANK_ROLES.map(r => r.id);
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                // Find the highest rank role this member currently has
                let currentRankIdx = 0;
                for (let i = 0; i < VOICE_RANK_ROLES.length; i++) {
                    if (member.roles.cache.has(VOICE_RANK_ROLES[i].id)) currentRankIdx = i;
                }
                const ach = rankAchievements.get(member.id) || { highestRankIdx: 0, apexCount: 0, hitApexThisMonth: false };
                if (currentRankIdx > ach.highestRankIdx) {
                    ach.highestRankIdx = currentRankIdx;
                    rankAchievements.set(member.id, ach);
                    healed++;
                }
            }
            if (healed > 0) console.log(`[BeastBot] Self-healed rankAchievements for ${healed} members from Discord roles`);
        } catch (e) { console.error('[BeastBot] rankAchievements self-heal failed:', e.message); }

        // Restore AFK state from member nicknames — catches anyone whose AFK wasn't in backup
        try {
            let afkRestored = 0;
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                if (!member.displayName.startsWith('[AFK]')) continue;
                if (afkUsers.has(member.id)) continue; // already restored from backup
                const originalNickname = member.displayName.replace(/^\[AFK\]\s*/, '');
                afkUsers.set(member.id, { reason: 'AFK', originalNickname, timestamp: Date.now() });
                afkRestored++;
            }
            if (afkRestored > 0) console.log(`[BeastBot] Restored ${afkRestored} AFK users from nicknames`);
        } catch (e) { console.error('[BeastBot] AFK nickname restore failed:', e.message); }

        // Clear all AFKs on startup — anyone not actively in voice shouldn't remain AFK
        try {
            const voiceUserIds = new Set(
                [...guild.channels.cache.values()]
                    .filter(ch => ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice)
                    .flatMap(ch => [...ch.members.keys()])
            );
            let afkCleared = 0;
            for (const [uid, afkData] of [...afkUsers]) {
                if (voiceUserIds.has(uid)) continue; // still in VC, leave them alone
                const member = guild.members.cache.get(uid);
                afkUsers.delete(uid);
                if (member) {
                    try { await member.setNickname(afkData.originalNickname); } catch (_) {}
                }
                afkCleared++;
            }
            if (afkCleared > 0) console.log(`[BeastBot] Cleared ${afkCleared} stale AFK users on startup`);
        } catch (e) { console.error('[BeastBot] AFK startup clear failed:', e.message); }

        // Pre-warm emoji image cache for rank pill rendering
        Promise.all(VOICE_RANK_ROLES.map(r => {
            const e = extractFirstEmoji(r.name);
            return e ? loadEmojiImage(e) : null;
        })).then(() => console.log('[BeastBot] Emoji image cache warmed'));
        setInterval(() => checkMonthlyReset(guild).catch(() => {}), 60 * 60 * 1000);
        setInterval(() => checkWeeklyBumpReset(guild).catch(() => {}), 60 * 60 * 1000);
        setInterval(() => checkUnscrambleWeeklyReset(guild).catch(() => {}), 60 * 60 * 1000);
        setInterval(() => checkQuarantineExpiry().catch(() => {}), 5 * 60 * 1000); // check every 5 min
        setInterval(() => sweepMediaUnlockEligibility(guild).catch(() => {}), 5 * 60 * 1000); // check every 5 min
    setInterval(() => checkAnnounceSchedule().catch(() => {}), 60 * 60 * 1000); // check every hour
        pushDiscordWidget().catch(() => {});
        setInterval(() => pushDiscordWidget().catch(() => {}), 15 * 60 * 1000);
        refreshYoutubeSlots().catch(() => {});
        setInterval(() => refreshYoutubeSlots().catch(() => {}), 60 * 60 * 1000);

        // Resume tracking for members already in voice channels
        guild.channels.cache
            .filter(ch => (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice) && ch.id !== AFK_CHANNEL_ID && ch.id !== TEMP_VC_TRIGGER_ID && !NO_XP_VC_IDS.has(ch.id))
            .forEach(ch => ch.members.forEach(member => {
                if (!member.user.bot) {
                    const existing = voiceMinutes.get(member.id) || { total: 0, days: new Map() };
                    voiceStartTimes.set(member.id, {
                        startMs: Date.now(),
                        baseTotal: existing.total,
                        baseDays: new Map(existing.days),
                        savedElapsed: 0,
                    });
                    voiceEnhancements.set(member.id, {
                        camera: member.voice.selfVideo || false,
                        stream: member.voice.selfStream || false,
                        inStage: ch.type === ChannelType.GuildStageVoice,
                    });
                }
            }));
        console.log(`[BeastBot] Resumed voice tracking for ${voiceStartTimes.size} active members`);

        // Tick every 60s — update voiceMinutes + bonus XP + rank checks
        setInterval(async () => {
            const today = todayStr();
            for (const [uid] of voiceStartTimes) {
                creditVoiceTime(uid);
                // Bonus XP: +1/min camera, +1/min stream
                const bonus = getXpMultiplier(uid) - 1.0;
                if (bonus > 0) {
                    const bData = voiceBonusXp.get(uid) || { total: 0, days: new Map() };
                    bData.total += bonus;
                    bData.days.set(today, (bData.days.get(today) || 0) + bonus);
                    voiceBonusXp.set(uid, bData);
                }
                // Live rank update — fires rank-up message the minute they cross a threshold
                const member = guild.members.cache.get(uid);
                if (member) assignVoiceRank(member, monthlyActivityScore(uid)).catch(() => {});
            }

            // Voice streaks — +1 minute toward today's goal for everyone earning voice time
            await streakTick([...voiceStartTimes.keys()]).catch(e => console.error('[Streaks] tick failed:', e.message));

            // Save snapshot immediately after crediting — guarantees fresh data in backup
            await saveDiscordBackup().catch(e => console.error('[BeastBot] 60s backup failed:', e.message));
            await saveDailySnapshot();
            await saveFirestoreDaily();
        }, 60 * 1000);
    }

    // Check for anniversary milestones daily
    setInterval(() => checkAnniversaries(), 24 * 60 * 60 * 1000);
    setTimeout(() => checkAnniversaries(), 30000); // check 30s after startup

    // Register slash commands
    try {
        const rest = new REST({ version: '10' }).setToken(TOKEN);
        const commands = [
            new SlashCommandBuilder()
                .setName('leaderboard')
                .setDescription('Show the top 10 most active members in the server'),
            new SlashCommandBuilder()
                .setName('rank')
                .setDescription('Check your message count and rank')
                .addUserOption(opt => opt.setName('user').setDescription('User to check (defaults to you)')),
            new SlashCommandBuilder()
                .setName('leavetimer')
                .setDescription('Set a timer to automatically leave voice chat')
                .addIntegerOption(opt => opt.setName('minutes').setDescription('Minutes before you leave (1-120)').setRequired(true).setMinValue(1).setMaxValue(120))
                .addStringOption(opt => opt.setName('reason').setDescription('Why are you leaving? (shown to others)')),
            new SlashCommandBuilder()
                .setName('canceltimer')
                .setDescription('Cancel your active leave timer'),
            new SlashCommandBuilder()
                .setName('afk')
                .setDescription('Set yourself as AFK in voice chat')
                .addStringOption(opt => opt.setName('reason').setDescription('Why are you AFK?')),
            new SlashCommandBuilder()
                .setName('cleanvcs')
                .setDescription('Clean up empty temporary voice channels (admin only)'),
            new SlashCommandBuilder()
                .setName('assignbronze')
                .setDescription('(Owner only) Assign Bronze I to every member without a rank role'),
            new SlashCommandBuilder()
                .setName('scanmessages')
                .setDescription('(Owner only) Scan all channels and rebuild message counts from Discord history')
                .addIntegerOption(opt => opt.setName('days').setDescription('How many days back to scan (default 30)').setRequired(false).setMinValue(1).setMaxValue(90)),
            new SlashCommandBuilder()
                .setName('scanreactions')
                .setDescription('(Owner only) Scan recent messages and backfill reaction counts for all users')
                .addIntegerOption(opt => opt.setName('days').setDescription('How many days back to scan (default 2, max 7)').setRequired(false).setMinValue(1).setMaxValue(7)),
            new SlashCommandBuilder()
                .setName('resetmessages')
                .setDescription('(Owner only) Wipe all message counts to zero and re-sync ranks'),
            new SlashCommandBuilder()
                .setName('me')
                .setDescription('View your stats and rank'),
            new SlashCommandBuilder()
                .setName('profile')
                .setDescription('View your stats and rank'),
            new SlashCommandBuilder()
                .setName('rank-tutorial')
                .setDescription('Learn how the TrueBeast ranking system works'),
            new SlashCommandBuilder()
                .setName('verified-tutorial')
                .setDescription('Learn how to unlock media & links (get 🔓 Verified) — shows your progress'),
            new SlashCommandBuilder()
                .setName('wall-of-shame')
                .setDescription('View counting game stats and wall of shame'),
            new SlashCommandBuilder()
                .setName('resetcounting')
                .setDescription('(Owner only) Reset the counting game to zero'),
            new SlashCommandBuilder()
                .setName('set-counter')
                .setDescription('(Owner only) Manually set the current count to a specific number')
                .addIntegerOption(opt => opt.setName('number').setDescription('The number to set the count to').setRequired(true).setMinValue(1)),
            new SlashCommandBuilder()
                .setName('xp')
                .setDescription('(Owner/Mod) Give or remove XP from a user')
                .addSubcommand(sub => sub
                    .setName('give')
                    .setDescription('Give XP to a user')
                    .addUserOption(opt => opt.setName('user').setDescription('The user to give XP to').setRequired(true))
                    .addIntegerOption(opt => opt.setName('amount').setDescription('Amount of XP to give').setRequired(true).setMinValue(1)))
                .addSubcommand(sub => sub
                    .setName('remove')
                    .setDescription('Remove XP from a user')
                    .addUserOption(opt => opt.setName('user').setDescription('The user to remove XP from').setRequired(true))
                    .addIntegerOption(opt => opt.setName('amount').setDescription('Amount of XP to remove').setRequired(true).setMinValue(1))),
            new SlashCommandBuilder()
                .setName('counting-set-record')
                .setDescription('(Owner only) Set the all-time counting record')
                .addIntegerOption(opt => opt.setName('number').setDescription('The record number').setRequired(true).setMinValue(1)),
            new SlashCommandBuilder()
                .setName('counting-add-shame')
                .setDescription('(Owner only) Add/update a user on the wall of shame')
                .addUserOption(opt => opt.setName('user').setDescription('The user who ruined the count').setRequired(true))
                .addIntegerOption(opt => opt.setName('highest_fail').setDescription('Their highest count ruined at').setRequired(true).setMinValue(1)),
            new SlashCommandBuilder()
                .setName('counting-remove-shame')
                .setDescription('(Owner only) Remove all wall of shame entries for a user')
                .addUserOption(opt => opt.setName('user').setDescription('The user to remove').setRequired(true)),
            new SlashCommandBuilder()
                .setName('reset-ranks')
                .setDescription('(Owner only) Reset everyone to Bronze I and clear rank achievement records'),
            new SlashCommandBuilder()
                .setName('apex-grant')
                .setDescription('(Owner only) Manually set a user\'s Apex count')
                .addUserOption(opt => opt.setName('user').setDescription('User to adjust').setRequired(true))
                .addIntegerOption(opt => opt.setName('count').setDescription('Apex count to set').setRequired(true).setMinValue(0)),
            new SlashCommandBuilder()
                .setName('adjust-stats')
                .setDescription('(Owner only) Manually set a user\'s messages, reactions, or voice minutes')
                .addUserOption(opt => opt.setName('user').setDescription('User to adjust').setRequired(true))
                .addStringOption(opt => opt.setName('stat')
                    .setDescription('Which stat to adjust')
                    .setRequired(true)
                    .addChoices(
                        { name: 'Messages (total sent)', value: 'messages' },
                        { name: 'Reactions (total given)', value: 'reactions' },
                        { name: 'Voice minutes (total)', value: 'voice' },
                    ))
                .addIntegerOption(opt => opt.setName('value').setDescription('New total value to set').setRequired(true).setMinValue(0)),
            new SlashCommandBuilder()
                .setName('restart')
                .setDescription('(Owner only) Restart the bot'),
            // ── Mod commands ──────────────────────────────────────────────────
            new SlashCommandBuilder()
                .setName('ban')
                .setDescription('Ban a member from the server')
                .addUserOption(opt => opt.setName('user').setDescription('Member to ban').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason for ban'))
                .addIntegerOption(opt => opt.setName('delete_days').setDescription('Days of messages to delete (0-7)').setMinValue(0).setMaxValue(7)),
            new SlashCommandBuilder()
                .setName('tempban')
                .setDescription('Temporarily ban a member (e.g. 1h, 2d, 1w)')
                .addUserOption(opt => opt.setName('user').setDescription('Member to ban').setRequired(true))
                .addStringOption(opt => opt.setName('duration').setDescription('Duration e.g. 1h, 2d, 1w').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason')),
            new SlashCommandBuilder()
                .setName('kick')
                .setDescription('Kick a member from the server')
                .addUserOption(opt => opt.setName('user').setDescription('Member to kick').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason')),
            new SlashCommandBuilder()
                .setName('mute')
                .setDescription('Mute (timeout) a member for 28 days')
                .addUserOption(opt => opt.setName('user').setDescription('Member to mute').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason')),
            new SlashCommandBuilder()
                .setName('tempmute')
                .setDescription('Temporarily mute (timeout) a member (e.g. 10m, 2h, 1d)')
                .addUserOption(opt => opt.setName('user').setDescription('Member to mute').setRequired(true))
                .addStringOption(opt => opt.setName('duration').setDescription('Duration e.g. 10m, 2h, 1d').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason')),
            new SlashCommandBuilder()
                .setName('unmute')
                .setDescription('Remove timeout from a member')
                .addUserOption(opt => opt.setName('user').setDescription('Member to unmute').setRequired(true)),
            new SlashCommandBuilder()
                .setName('unban')
                .setDescription('Unban a member by their user ID')
                .addStringOption(opt => opt.setName('userid').setDescription('User ID to unban').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason')),
            new SlashCommandBuilder()
                .setName('warn')
                .setDescription('Warn a member')
                .addUserOption(opt => opt.setName('user').setDescription('Member to warn').setRequired(true))
                .addStringOption(opt => opt.setName('reason').setDescription('Reason for warning').setRequired(true)),
            new SlashCommandBuilder()
                .setName('infractions')
                .setDescription('View a member\'s infractions')
                .addUserOption(opt => opt.setName('user').setDescription('Member to check').setRequired(true)),
            new SlashCommandBuilder()
                .setName('clear-all-infractions')
                .setDescription('(Mod only) Clear all infractions for every member'),
            // ── Security toolkit ─────────────────────────────────────────────
            new SlashCommandBuilder()
                .setName('security')
                .setDescription('(Mod only) Gradual-access security toolkit')
                .addSubcommand(sub => sub
                    .setName('restrict')
                    .setDescription('Timeout a member, freeze their progression, and open a case')
                    .addUserOption(opt => opt.setName('member').setDescription('Member to restrict').setRequired(true))
                    .addStringOption(opt => opt.setName('reason').setDescription('Reason').setRequired(true))
                    .addStringOption(opt => opt.setName('duration').setDescription('Timeout duration e.g. 10m, 1h, 1d (default 10m)')))
                .addSubcommand(sub => sub
                    .setName('release')
                    .setDescription('Remove a security restriction after review')
                    .addUserOption(opt => opt.setName('member').setDescription('Member to release').setRequired(true))
                    .addStringOption(opt => opt.setName('reason').setDescription('Reason')))
                .addSubcommand(sub => sub
                    .setName('lockdown')
                    .setDescription('Temporarily stop ordinary posting in public channels')
                    .addStringOption(opt => opt.setName('reason').setDescription('Reason').setRequired(true))
                    .addChannelOption(opt => opt.setName('channel1').setDescription('Channel to lock (defaults to the configured list)'))
                    .addChannelOption(opt => opt.setName('channel2').setDescription('Additional channel to lock'))
                    .addChannelOption(opt => opt.setName('channel3').setDescription('Additional channel to lock')))
                .addSubcommand(sub => sub
                    .setName('restore')
                    .setDescription('Restore permissions changed by the active lockdown'))
                .addSubcommandGroup(group => group
                    .setName('config')
                    .setDescription('Tune security thresholds — adjustable without a redeploy')
                    .addSubcommand(sub => sub
                        .setName('media-channel')
                        .setDescription('Add/remove a designated media/meme/gaming channel')
                        .addStringOption(opt => opt.setName('action').setDescription('Add or remove').setRequired(true)
                            .addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
                        .addChannelOption(opt => opt.setName('channel').setDescription('Channel').setRequired(true)))
                    .addSubcommand(sub => sub
                        .setName('lockdown-channel')
                        .setDescription('Add/remove a default /security lockdown target channel')
                        .addStringOption(opt => opt.setName('action').setDescription('Add or remove').setRequired(true)
                            .addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
                        .addChannelOption(opt => opt.setName('channel').setDescription('Channel').setRequired(true)))
                    .addSubcommand(sub => sub
                        .setName('threshold')
                        .setDescription('Adjust a media-unlock or NSFW-detection threshold')
                        .addStringOption(opt => opt.setName('type').setDescription('Which threshold').setRequired(true)
                            .addChoices(
                                { name: 'XP (Silver I default)', value: 'xp' },
                                { name: 'Hours in server', value: 'hours' },
                                { name: 'Distinct active days', value: 'days' },
                                { name: 'NSFW detection sensitivity (0-100)', value: 'nsfw' },
                                { name: 'NSFW violations before quarantine', value: 'nsfw-quarantine-after' },
                            ))
                        .addIntegerOption(opt => opt.setName('value').setDescription('New value').setRequired(true).setMinValue(0)))
                    .addSubcommand(sub => sub
                        .setName('nsfw-domain')
                        .setDescription('Add/remove a domain from the blocked adult-content list')
                        .addStringOption(opt => opt.setName('action').setDescription('Add or remove').setRequired(true)
                            .addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
                        .addStringOption(opt => opt.setName('domain').setDescription('Domain, e.g. example.com (no https:// or www.)').setRequired(true)))
                    .addSubcommand(sub => sub
                        .setName('show')
                        .setDescription('Show the current security config'))),
            new SlashCommandBuilder()
                .setName('report')
                .setDescription('Privately report a member to staff')
                .addUserOption(opt => opt.setName('member').setDescription('Who are you reporting?').setRequired(true))
                .addStringOption(opt => opt.setName('category').setDescription('Category').setRequired(true)
                    .addChoices(
                        { name: 'Harassment or bullying', value: 'harassment' },
                        { name: 'Spam or scam', value: 'spam' },
                        { name: 'Unwanted or inappropriate DM', value: 'dm' },
                        { name: 'Other', value: 'other' },
                    ))
                .addStringOption(opt => opt.setName('explanation').setDescription('What happened?').setRequired(true).setMaxLength(1000))
                .addStringOption(opt => opt.setName('message_link').setDescription('Link or ID of a relevant message (optional)')),
            new SlashCommandBuilder()
                .setName('privacy-tips')
                .setDescription('How to control who can DM you on this server'),
            new ContextMenuCommandBuilder()
                .setName('Report Message')
                .setType(ApplicationCommandType.Message),
            new ContextMenuCommandBuilder()
                .setName('Party!')
                .setType(ApplicationCommandType.Message),
            new SlashCommandBuilder()
                .setName('vcreq')
                .setDescription('Ask someone in a voice room to let you in')
                .addUserOption(opt => opt.setName('user').setDescription('Someone inside the room you want to join').setRequired(true)),
            new SlashCommandBuilder()
                .setName('party')
                .setDescription('Throw a party on a message with a pile of party emojis 🥳')
                .addStringOption(opt => opt.setName('message').setDescription('Message link or ID (defaults to the latest message here)')),
            new SlashCommandBuilder()
                .setName('clear')
                .setDescription('Delete messages in a channel')
                .addIntegerOption(opt => opt.setName('amount').setDescription('Number of messages to delete (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
                .addChannelOption(opt => opt.setName('channel').setDescription('Channel to clear (defaults to current)')),
            new SlashCommandBuilder()
                .setName('purge-app')
                .setDescription('(Owner only) Delete all recent messages from a bot/app across every channel')
                .addStringOption(opt => opt.setName('app_id').setDescription('User/App ID of the bot to purge (use this OR name, not both)').setRequired(false))
                .addStringOption(opt => opt.setName('name').setDescription('Display name of the app/webhook author to purge (case-insensitive)').setRequired(false)),
            new SlashCommandBuilder()
                .setName('kick-app')
                .setDescription('(Owner only) Kick a bot/app from the server')
                .addStringOption(opt => opt.setName('app_id').setDescription('User/App ID of the bot to kick').setRequired(true)),
            new SlashCommandBuilder()
                .setName('slowmode')
                .setDescription('Set slowmode in a channel (0 = disable)')
                .addIntegerOption(opt => opt.setName('seconds').setDescription('Seconds between messages (0-21600)').setRequired(true).setMinValue(0).setMaxValue(21600))
                .addChannelOption(opt => opt.setName('channel').setDescription('Channel (defaults to current)')),
            new SlashCommandBuilder()
                .setName('user-info')
                .setDescription('Get information about a member')
                .addUserOption(opt => opt.setName('user').setDescription('Member to inspect (defaults to you)')),
            new SlashCommandBuilder()
                .setName('role-info')
                .setDescription('Get information about a role')
                .addRoleOption(opt => opt.setName('role').setDescription('Role to inspect').setRequired(true)),
            new SlashCommandBuilder()
                .setName('server-info')
                .setDescription('Get information about the server'),
            new SlashCommandBuilder()
                .setName('say')
                .setDescription('(Owner only) Send a message as the bot')
                .addChannelOption(opt => opt.setName('channel').setDescription('Channel to send to').setRequired(true))
                .addStringOption(opt => opt.setName('message').setDescription('Message content').setRequired(true)),
            new SlashCommandBuilder()
                .setName('announce-draft')
                .setDescription('(Owner/Mod) Draft an announcement with Claude — auto image + smart buttons')
                .addStringOption(opt => opt.setName('prompt').setDescription('What should the announcement say?').setRequired(true))
                .addChannelOption(opt => opt.setName('channel').setDescription('Channel to post to once approved').setRequired(true)),
            new SlashCommandBuilder()
                .setName('dm')
                .setDescription('(Mod only) Send an anonymous DM to a member as the bot')
                .addUserOption(opt => opt.setName('user').setDescription('Member to DM').setRequired(true))
                .addStringOption(opt => opt.setName('message').setDescription('Message content').setRequired(true)),
            new SlashCommandBuilder()
                .setName('setup-thoughts')
                .setDescription('(Owner only) Post the Share Your Thoughts prompt in the thoughts channel'),
            new SlashCommandBuilder()
                .setName('setup-poop')
                .setDescription('(Owner only) Post the Poop Rating prompt in the poop channel'),
            // ── Backup management ────────────────────────────────────────────
            new SlashCommandBuilder()
                .setName('backup-status')
                .setDescription('(Owner only) View current backup status and data summary'),
            new SlashCommandBuilder()
                .setName('backup-snapshot')
                .setDescription('(Owner only) Force a daily snapshot right now'),
            new SlashCommandBuilder()
                .setName('backup-list')
                .setDescription('(Owner only) List all available daily snapshots'),
            new SlashCommandBuilder()
                .setName('backup-restore')
                .setDescription('(Owner only) Restore data from a daily snapshot')
                .addStringOption(opt => opt.setName('date').setDescription('Date to restore (YYYY-MM-DD)').setRequired(true)),
            new SlashCommandBuilder()
                .setName('backup-wipe')
                .setDescription('(Owner only) Wipe ALL data — everyone starts at 0'),
            new SlashCommandBuilder()
                .setName('imposter')
                .setDescription('Play the Imposter word deduction game in #imposter-game')
                .addSubcommand(sub => sub.setName('start').setDescription('Start a new game lobby'))
                .addSubcommand(sub => sub.setName('stop').setDescription('End the current game (host or mod)'))
                .addSubcommand(sub => sub.setName('clear').setDescription('Delete all messages in the imposter channel (host or mod)'))
                .addSubcommand(sub => sub.setName('help').setDescription('How to play + how to edit questions')),
            new SlashCommandBuilder()
                .setName('redeploy')
                .setDescription('(Owner only) Trigger a full bot redeploy via GitHub Actions'),
            new SlashCommandBuilder()
                .setName('traitors')
                .setDescription('Play The Traitors social deduction game in #traitors-game')
                .addSubcommand(sub => sub.setName('start').setDescription('Start a new game lobby'))
                .addSubcommand(sub => sub.setName('stop').setDescription('End the current game (host or mod)'))
                .addSubcommand(sub => sub.setName('status').setDescription('Show the current game status'))
                .addSubcommand(sub => sub.setName('help').setDescription('How to play The Traitors'))
                .addSubcommand(sub => sub.setName('clear').setDescription('Delete all messages in the traitors channel (host or mod)')),
            new SlashCommandBuilder()
                .setName('escaperoom')
                .setDescription('Play a procedurally generated escape room in #escape-room')
                .addSubcommand(sub => sub.setName('start').setDescription('Start a new escape room lobby')
                    .addStringOption(opt => opt.setName('mode').setDescription('Co-op (shared room) or Race (everyone gets their own)')
                        .addChoices({ name: 'Co-op — solve together', value: 'coop' }, { name: 'Race — everyone for themselves', value: 'race' })))
                .addSubcommand(sub => sub.setName('stop').setDescription('End the current game (host or mod)'))
                .addSubcommand(sub => sub.setName('status').setDescription('Show the current game status'))
                .addSubcommand(sub => sub.setName('help').setDescription('How to play the Escape Room')),
            new SlashCommandBuilder()
                .setName('role-panel')
                .setDescription('Manage reaction role panels')
                .addSubcommand(sub => sub
                    .setName('create')
                    .setDescription('(Owner only) Create a new role panel')
                    .addStringOption(opt => opt.setName('title').setDescription('Panel title').setRequired(true).setMaxLength(80))
                    .addStringOption(opt => opt.setName('description').setDescription('Panel description').setRequired(true).setMaxLength(500))
                    .addRoleOption(opt => opt.setName('role1').setDescription('Role for button 1').setRequired(true))
                    .addStringOption(opt => opt.setName('label1').setDescription('Label for button 1').setRequired(true).setMaxLength(25))
                    .addStringOption(opt => opt.setName('emoji1').setDescription('Emoji for button 1').setRequired(true).setMaxLength(100))
                    .addRoleOption(opt => opt.setName('role2').setDescription('Role for button 2').setRequired(false))
                    .addStringOption(opt => opt.setName('label2').setDescription('Label for button 2').setRequired(false).setMaxLength(25))
                    .addStringOption(opt => opt.setName('emoji2').setDescription('Emoji for button 2').setRequired(false).setMaxLength(100))
                    .addRoleOption(opt => opt.setName('role3').setDescription('Role for button 3').setRequired(false))
                    .addStringOption(opt => opt.setName('label3').setDescription('Label for button 3').setRequired(false).setMaxLength(25))
                    .addStringOption(opt => opt.setName('emoji3').setDescription('Emoji for button 3').setRequired(false).setMaxLength(100))
                    .addRoleOption(opt => opt.setName('role4').setDescription('Role for button 4').setRequired(false))
                    .addStringOption(opt => opt.setName('label4').setDescription('Label for button 4').setRequired(false).setMaxLength(25))
                    .addStringOption(opt => opt.setName('emoji4').setDescription('Emoji for button 4').setRequired(false).setMaxLength(100))
                    .addRoleOption(opt => opt.setName('role5').setDescription('Role for button 5').setRequired(false))
                    .addStringOption(opt => opt.setName('label5').setDescription('Label for button 5').setRequired(false).setMaxLength(25))
                    .addStringOption(opt => opt.setName('emoji5').setDescription('Emoji for button 5').setRequired(false).setMaxLength(100))
                ),
            new SlashCommandBuilder()
                .setName('ai-context')
                .setDescription('(Owner only) Manage the AI bot knowledge base')
                .addSubcommand(sub => sub
                    .setName('add')
                    .setDescription('Add a new entry to the AI knowledge base')
                    .addStringOption(opt => opt.setName('topic').setDescription('Topic/title for this entry').setRequired(true).setMaxLength(100))
                    .addStringOption(opt => opt.setName('content').setDescription('The information to store').setRequired(true).setMaxLength(1500))
                )
                .addSubcommand(sub => sub
                    .setName('remove')
                    .setDescription('Remove an entry from the AI knowledge base')
                    .addStringOption(opt => opt.setName('topic').setDescription('Topic to remove — use /ai-context list to see exact names').setRequired(true))
                )
                .addSubcommand(sub => sub
                    .setName('list')
                    .setDescription('List all current AI knowledge base entries')
                ),
            new SlashCommandBuilder()
                .setName('bump-leaderboard')
                .setDescription('Show who has bumped the server the most this week'),
            new SlashCommandBuilder()
                .setName('unscramble-leaderboard')
                .setDescription('Show the all-time Unscramble leaderboard'),
            new SlashCommandBuilder()
                .setName('unscramble-duel')
                .setDescription('Challenge someone to a 1v1 Unscramble duel!')
                .addUserOption(opt => opt.setName('opponent').setDescription('Who to challenge').setRequired(true))
                .addIntegerOption(opt => opt.setName('words').setDescription('First to solve this many words wins (2–15, default 5)').setMinValue(2).setMaxValue(15)),
            new SlashCommandBuilder()
                .setName('vip')
                .setDescription('Check your VIP status and pick perk roles'),
            new SlashCommandBuilder()
                .setName('widget-refresh')
                .setDescription('(Owner only) Manually refresh the Discord profile widget stats'),
            ...pondCommands,
            ...streakCommands,
            ...vcPingCommands,
            ...recorderCommands,
        ].map(c => c.toJSON());

        await rest.put(Routes.applicationGuildCommands(client.user.id, client.guilds.cache.first().id), { body: commands });
        console.log('[BeastBot] Slash commands registered');
    } catch (e) {
        console.error('[BeastBot] Failed to register slash commands:', e.stack || e.message);
    }

    // scheduleDiscordMeReminder(); // DISABLED — Discord.me reminder removed
    scheduleSpotlight();
    scheduleGiveawayCheck();

    // Restore bump timers from Firestore (survive restarts)
    try {
        const disboardData = await firestoreGet('botConfig', 'disboardTimer');
        // const discadiaData = await firestoreGet('botConfig', 'discadiaTimer'); // DISABLED
        const now = Date.now();

        if (disboardData && disboardData.fireAt > now) {
            const delay = disboardData.fireAt - now;
            if (disboardData.bumperId) lastBumperID = disboardData.bumperId;
            console.log(`[BeastBot] Restoring Disboard timer — fires in ${Math.round(delay / 60000)}m (last bumper: ${lastBumperID ?? 'unknown'})`);
            if (bumpTimer) clearTimeout(bumpTimer);
            bumpTimer = setTimeout(async () => {
                try {
                    const channel = await client.channels.fetch(BUMP_CHANNEL_ID);
                    const ping = lastBumperID ? ` <@${lastBumperID}>` : '';
                    await channel.send(`⏰ Time to bump!${ping} Run \`/bump\` to keep the server visible on Disboard.`);
                    console.log('[BeastBot] 🔔 Sent Disboard bump reminder');
                } catch (e) { console.error('[BeastBot] Failed to send bump reminder:', e.message); }
            }, delay);
        } else {
            console.log('[BeastBot] No active Disboard timer to restore');
        }

        // DISABLED — Discadia timer restore removed
        // if (discadiaData && discadiaData.fireAt > now) {
        //     const delay = discadiaData.fireAt - now;
        //     console.log(`[BeastBot] Restoring Discadia timer — fires in ${Math.round(delay / 60000)}m`);
        //     scheduleDiscadiaReminder(delay);
        // } else {
        //     scheduleDiscadiaReminder(10 * 60 * 60 * 1000);
        // }
    } catch (e) {
        console.error('[BeastBot] Failed to restore timers:', e.message);
        // scheduleDiscadiaReminder(10 * 60 * 60 * 1000); // DISABLED
    }

    // Restore bump leaderboard from Firestore
    try {
        const bumpData = await firestoreGet('botConfig', 'bumpLeaderboard');
        if (bumpData) {
            _bumpWeekKey  = bumpData.weekKey   || null;
            bumpKingUserId = bumpData.kingUserId || null;
            const weekKey       = getISOWeekKey();
            const storedWeek    = _bumpWeekKey;
            const weekCounts    = JSON.parse(bumpData.weekCounts   || '{}');
            const allTimeCounts = JSON.parse(bumpData.allTimeCounts || '{}');
            const activeWeek    = storedWeek === weekKey ? weekCounts : {};
            const allUsers = new Set([...Object.keys(activeWeek), ...Object.keys(allTimeCounts)]);
            for (const uid of allUsers) {
                bumpCounts.set(uid, {
                    weeks:   activeWeek[uid]    ? { [weekKey]: Number(activeWeek[uid]) }    : {},
                    allTime: allTimeCounts[uid] ? Number(allTimeCounts[uid]) : 0,
                });
            }
            console.log(`[BeastBot] Bump leaderboard restored — ${bumpCounts.size} bumpers, week: ${_bumpWeekKey ?? 'none'}, king: ${bumpKingUserId ?? 'none'}`);
        }
        await checkWeeklyBumpReset(client.guilds.cache.first()).catch(() => {});
    } catch (e) {
        console.error('[BeastBot] Failed to restore bump leaderboard:', e.message);
    }

    // Restore Unscramble scores from Firestore and kick off the first puzzle
    try {
        const usData = await firestoreGet('botConfig', 'unscrambleScores');
        if (usData && usData.scores) {
            const obj = JSON.parse(usData.scores);
            for (const [uid, score] of Object.entries(obj)) {
                const n = Number(score);
                if (n > 0) unscrambleScores.set(uid, n);
            }
            _unscrambleLoaded = true;
            console.log(`[BeastBot] 🔤 Unscramble scores restored — ${unscrambleScores.size} players`);
        }
    } catch (e) {
        console.error('[BeastBot] Failed to restore unscramble scores:', e.message);
    }
    try {
        const ueData = await firestoreGet('botConfig', 'unscrambleExpertScores');
        if (ueData && ueData.scores) {
            const obj = JSON.parse(ueData.scores);
            for (const [uid, score] of Object.entries(obj)) {
                const n = Number(score);
                if (n > 0) unscrambleExpertScores.set(uid, n);
            }
            _unscrambleExpertLoaded = true;
            console.log(`[BeastBot] 🔤 Unscramble expert scores restored — ${unscrambleExpertScores.size} players`);
        }
    } catch (e) {
        console.error('[BeastBot] Failed to restore unscramble expert scores:', e.message);
    }
    try {
        const uwData = await firestoreGet('botConfig', 'unscrambleWeekly');
        if (uwData && uwData.weekKey) {
            const currentWeek = getISOWeekKey();
            _unscrambleWeekKey = uwData.weekKey;
            unscramblerOfWeekId = uwData.roleHolderId || null;
            if (uwData.weekKey === currentWeek) {
                const reg = JSON.parse(uwData.regular || '{}');
                const exp = JSON.parse(uwData.expert  || '{}');
                for (const [uid, s] of Object.entries(reg)) unscrambleWeeklyScores.set(uid, Number(s));
                for (const [uid, s] of Object.entries(exp)) unscrambleExpertWeeklyScores.set(uid, Number(s));
            }
            console.log(`[BeastBot] 🔤 Unscramble weekly restored — week: ${uwData.weekKey}, reg: ${unscrambleWeeklyScores.size}, exp: ${unscrambleExpertWeeklyScores.size}`);
        }
    } catch (e) {
        console.error('[BeastBot] Failed to restore unscramble weekly:', e.message);
    }
    await checkUnscrambleWeeklyReset(client.guilds.cache.first()).catch(() => {});
    // Restore any active duels that were running before restart
    await restoreUnscrambleDuels().catch(e => console.error('[BeastBot] Duel restore error:', e.message));

    // Post first puzzle 30s after startup (gives the bot time to fully init)
    setTimeout(() => postUnscramblePuzzle().catch(() => {}), 30 * 1000);

    // Custom VCs: rename the Waiting Room, restore rooms, set up #create-a-vc and its panel
    await cvcInit().catch(e => console.error('[CustomVC] init failed:', e.message));

    // Planned sessions: restore sessions, set up #plan-a-session and its panel
    startSessions(client, {
        modRoleId: MOD_ROLE_ID, quarantineRoleId: QUARANTINE_ROLE_ID,
        // every session gets a red "Record this chat" card for its voice channel
        onSessionReady: (text, voice, hostId) => postRecordingStation(voice, text, { ownerId: hostId, kind: 'session' })
            .catch(e => console.error('[Recorder] session station failed:', e.message)),
    }).catch(e => console.error('[Sessions] init failed:', e.message));

    // VC Ping: /vcping is the only way to ping @vcping (2 a week, 15 min in voice first)
    startVcPing(client, { afkChannelId: AFK_CHANNEL_ID }).catch(e => console.error('[VcPing] init failed:', e.message));

    // Merch drops: opt-in Drops role + automatic release posts (drops-discord.js, driven by shop.js)
    setDropsClient(client);

    // Recorder: Craig-style multi-track recording, download API, resumes recordings cut off by a deploy
    startRecorder(client, { modRoleId: MOD_ROLE_ID, ownerId: OWNER_DISCORD_ID, vcOwner: id => tempVoiceChannels.get(id)?.ownerId })
        .catch(e => console.error('[Recorder] init failed:', e.message));
    // Custom rooms open from before this deploy get their recording card too (no-op if they have one)
    for (const [id, d] of tempVoiceChannels) {
        const ch = client.channels.cache.get(id);
        if (ch) postRecordingStation(ch, ch, { ownerId: d.ownerId, kind: 'room' }).catch(e => console.error('[Recorder] room station failed:', e.message));
    }

    // Load bot feature flags from Firestore (admin-toggled via admin panel)
    await getBotFeatures();
    setInterval(() => getBotFeatures().catch(() => {}), 30 * 60 * 1000); // refresh every 30 min

    // Casino: restore balances, find/create the private #casino channel and its panel
    startCasino(client, { testingChannelId: ANNOUNCE_TESTING_CHANNEL_ID, ownerId: OWNER_DISCORD_ID }).catch(e => console.error('[Casino] init failed:', e.message));

    // Start The Pond's hourly hunger/happiness decay tick
    startPondTicker(client);

    // Poll Firestore for queued Discord cards every 60s (filtered query = 0 reads when empty)
    setInterval(() => pollDiscordCards().catch(() => {}), 60 * 1000);
    setInterval(() => pollAnnounceDrafts().catch(() => {}), 20 * 1000);
    setTimeout(() => pollDiscordCards().catch(() => {}), 3000); // first poll 3s after ready

    // Heartbeat every 30 min so we can detect silent crashes
    setInterval(() => {
        console.log(`[BeastBot] 💓 heartbeat — uptime ${Math.round(process.uptime() / 60)}m`);
    }, 30 * 60 * 1000);

    // Load infractions + temp bans
    await loadInfractions();
    await loadTempBans();

    // Load security cases, tunable config, and any in-progress lockdown
    await loadSecurityCases();
    await loadSecurityConfig();
    await loadLockdownState();

    // Load the NSFW detection model in the background — downloads weights from a CDN on first
    // run, so don't block startup on it; checkMessageForNsfwContent no-ops until nsfwModel is set.
    loadNsfwModel().catch(e => console.error('[BeastBot] loadNsfwModel failed:', e.message));

    // Clean up daily snapshots older than 14 days
    cleanupOldSnapshots().catch(e => console.error('[BeastBot] Snapshot cleanup failed:', e.message));



});

// ── Unscramble Game Logic ─────────────────────────────────────────────────────

const UNSCRAMBLE_POOL        = UNSCRAMBLE_WORDS.filter(w => !UNSCRAMBLE_BANNED_WORDS.has(w));
const UNSCRAMBLE_EXPERT_POOL = UNSCRAMBLE_EXPERT_WORDS.filter(w => !UNSCRAMBLE_BANNED_WORDS.has(w));

function pickRandomWord() {
    return UNSCRAMBLE_POOL[Math.floor(Math.random() * UNSCRAMBLE_POOL.length)];
}

function pickRandomExpertWord() {
    return UNSCRAMBLE_EXPERT_POOL[Math.floor(Math.random() * UNSCRAMBLE_EXPERT_POOL.length)];
}

function scrambleWord(word) {
    const arr = word.split('');
    let tries = 30;
    do {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
    } while (arr.join('') === word && --tries > 0);
    return arr.join('');
}

async function saveUnscrambleScores() {
    if (!_unscrambleLoaded) return;
    const obj = {};
    for (const [uid, score] of unscrambleScores) obj[uid] = score;
    await firestoreSet('botConfig', 'unscrambleScores', {
        scores:  JSON.stringify(obj),
        savedAt: new Date().toISOString(),
    });
}

async function saveUnscrambleExpertScores() {
    if (!_unscrambleExpertLoaded) return;
    const obj = {};
    for (const [uid, score] of unscrambleExpertScores) obj[uid] = score;
    await firestoreSet('botConfig', 'unscrambleExpertScores', {
        scores:  JSON.stringify(obj),
        savedAt: new Date().toISOString(),
    });
}

async function saveUnscrambleWeekly() {
    const weekKey = _unscrambleWeekKey || getISOWeekKey();
    const reg = {};
    for (const [uid, s] of unscrambleWeeklyScores) reg[uid] = s;
    const exp = {};
    for (const [uid, s] of unscrambleExpertWeeklyScores) exp[uid] = s;
    await firestoreSet('botConfig', 'unscrambleWeekly', {
        weekKey,
        regular:        JSON.stringify(reg),
        expert:         JSON.stringify(exp),
        roleHolderId:   unscramblerOfWeekId ?? '',
        savedAt:        new Date().toISOString(),
    });
}

async function checkUnscrambleWeeklyReset(guild) {
    const currentWeek = getISOWeekKey();
    if (_unscrambleWeekKey === currentWeek) return;

    const oldWeek = _unscrambleWeekKey;
    _unscrambleWeekKey = currentWeek;

    if (!oldWeek) {
        await saveUnscrambleWeekly().catch(() => {});
        return;
    }

    // Gather last week's regular + expert entries
    const regEntries = [...unscrambleWeeklyScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const expEntries = [...unscrambleExpertWeeklyScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const topReg = regEntries[0] ?? null;

    // Post weekly results in #unscramble
    try {
        const channel = await client.channels.fetch(UNSCRAMBLE_CHANNEL_ID).catch(() => null);
        if (channel && (regEntries.length > 0 || expEntries.length > 0)) {
            const medals  = ['🥇', '🥈', '🥉'];
            const monday  = weekKeyToMonday(oldWeek);
            const weekLabel = monday
                ? monday.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
                : oldWeek;

            const regLines = regEntries.slice(0, 5).map(([uid, s], i) =>
                `${medals[i] || `**${i + 1}.**`} <@${uid}> — **${s}** word${s === 1 ? '' : 's'}`);
            const expLines = expEntries.slice(0, 5).map(([uid, s], i) =>
                `${medals[i] || `**${i + 1}.**`} <@${uid}> — **${s}** word${s === 1 ? '' : 's'}`);

            const crownLine = topReg ? `\n👑 <@${topReg[0]}> is this week's **Unscrambler of the Week!**` : '';

            await channel.send({
                content: topReg ? `<@${topReg[0]}>` : null,
                embeds: [{
                    color: 0xff9900,
                    title: '🏆 Weekly Unscramble Results',
                    description: crownLine,
                    fields: [
                        { name: '🟠 Regular', value: regLines.join('\n') || '*No solves this week*', inline: true },
                        { name: '🔴 Expert', value: expLines.join('\n') || '*No solves this week*', inline: true },
                    ],
                    footer: { text: `Week of ${weekLabel} · New week starting now!` },
                    timestamp: new Date().toISOString(),
                }],
            });
        }
    } catch (e) {
        console.error('[BeastBot] Failed to post unscramble weekly results:', e.message);
    }

    // Reassign Unscrambler of the Week role
    if (UNSCRAMBLER_ROLE_ID && guild) {
        if (unscramblerOfWeekId && unscramblerOfWeekId !== topReg?.[0]) {
            try {
                const old = await guild.members.fetch(unscramblerOfWeekId);
                await old.roles.remove(UNSCRAMBLER_ROLE_ID);
            } catch (_) {}
        }
        if (topReg?.[0]) {
            try {
                const winner = await guild.members.fetch(topReg[0]);
                await winner.roles.add(UNSCRAMBLER_ROLE_ID);
            } catch (_) {}
        }
        unscramblerOfWeekId = topReg?.[0] ?? null;
    }

    // Clear weekly maps for the new week
    unscrambleWeeklyScores.clear();
    unscrambleExpertWeeklyScores.clear();
    await saveUnscrambleWeekly().catch(() => {});
    console.log(`[BeastBot] 🔤 Unscramble weekly reset for ${oldWeek} → ${currentWeek}`);
}

function scheduleNextUnscramblePuzzle() {
    if (unscrambleTimer) clearTimeout(unscrambleTimer);
    const delay = (3 + Math.floor(Math.random() * 5)) * 60 * 1000; // 3–8 min after both solved
    unscrambleTimer = setTimeout(() => postUnscramblePuzzle().catch(() => {}), delay);
}

async function postUnscramblePuzzle() {
    if (!botFeatures.unscrambleGame) return;
    const channel = await client.channels.fetch(UNSCRAMBLE_CHANNEL_ID).catch(() => null);
    if (!channel) return;

    const word         = pickRandomWord();
    const scrambled    = scrambleWord(word);
    const expertWord   = pickRandomExpertWord();
    const expertScr    = scrambleWord(expertWord);

    const msg = await channel.send({ embeds: [{
        color: 0xff9900,
        title: '🔤 Unscramble the Words!',
        description: [
            `🟠 **Regular** — ${word.length} letters`,
            `## \`${scrambled.toUpperCase()}\``,
            ``,
            `🔴 **Expert** — ${expertWord.length} letters`,
            `## \`${expertScr.toUpperCase()}\``,
            ``,
            `Type your answer in chat — first correct guess for each wins a point on its leaderboard!`,
        ].join('\n'),
        footer: { text: 'Regular (4–6 letters) • Expert (7–10 letters) • 8–20 min per round' },
        timestamp: new Date().toISOString(),
    }] }).catch(() => null);

    unscramblePuzzle = {
        word, scrambled,
        expertWord, expertScrambled: expertScr,
        messageId: msg?.id ?? null,
        startedAt: Date.now(),
        regularSolvedBy: null,
        expertSolvedBy:  null,
    };

    console.log(`[BeastBot] 🔤 Unscramble: "${scrambled}"(${word}) + expert "${expertScr}"(${expertWord})`);
}

async function handleUnscrambleMessage(message) {
    if (message.author.bot) return;
    if (!botFeatures.unscrambleGame) return;
    if (/\s/.test(message.content.trim())) return;
    if (!unscramblePuzzle) return;

    const guess = message.content.trim().toLowerCase();
    const uid   = message.author.id;
    let hit     = false;

    // ── Regular word ─────────────────────────────────────────────────────────
    if (!unscramblePuzzle.regularSolvedBy && guess === unscramblePuzzle.word) {
        const solvedWord = unscramblePuzzle.word;
        unscramblePuzzle.regularSolvedBy = uid;

        const allTime = (unscrambleScores.get(uid) || 0) + 1;
        unscrambleScores.set(uid, allTime);
        _unscrambleLoaded = true;

        const weekly = (unscrambleWeeklyScores.get(uid) || 0) + 1;
        unscrambleWeeklyScores.set(uid, weekly);

        await message.react('✅').catch(() => {});
        const expertStillOpen = !unscramblePuzzle?.expertSolvedBy;
        await message.channel.send({ embeds: [{
            color: 0x00cc44,
            title: '🟠 Regular — Correct!',
            description: `<@${uid}> solved the regular word! It was **${solvedWord}**.\nThey have **${allTime}** all-time solve${allTime === 1 ? '' : 's'} and **${weekly}** this week.`,
            footer: { text: expertStillOpen ? '🔴 Expert word still open!' : '✅ Both words solved!' },
            timestamp: new Date().toISOString(),
        }] }).catch(() => {});

        saveUnscrambleScores().catch(() => {});
        saveUnscrambleWeekly().catch(() => {});

        if (unscramblePuzzle?.expertSolvedBy) {
            unscramblePuzzle = null;
            scheduleNextUnscramblePuzzle();
        }
        hit = true;
    }

    // ── Expert word ──────────────────────────────────────────────────────────
    if (!unscramblePuzzle?.expertSolvedBy && unscramblePuzzle && guess === unscramblePuzzle.expertWord) {
        const solvedWord = unscramblePuzzle.expertWord;
        unscramblePuzzle.expertSolvedBy = uid;

        const allTime = (unscrambleExpertScores.get(uid) || 0) + 1;
        unscrambleExpertScores.set(uid, allTime);
        _unscrambleExpertLoaded = true;

        const weekly = (unscrambleExpertWeeklyScores.get(uid) || 0) + 1;
        unscrambleExpertWeeklyScores.set(uid, weekly);

        await message.react('✅').catch(() => {});
        const regularStillOpen = !unscramblePuzzle?.regularSolvedBy;
        await message.channel.send({ embeds: [{
            color: 0x9b59b6,
            title: '🔴 Expert — Correct!',
            description: `<@${uid}> solved the expert word! It was **${solvedWord}**.\nThey have **${allTime}** expert solve${allTime === 1 ? '' : 's'} and **${weekly}** this week.`,
            footer: { text: regularStillOpen ? '🟠 Regular word still open!' : '✅ Both words solved!' },
            timestamp: new Date().toISOString(),
        }] }).catch(() => {});

        saveUnscrambleExpertScores().catch(() => {});
        saveUnscrambleWeekly().catch(() => {});

        if (unscramblePuzzle?.regularSolvedBy) {
            unscramblePuzzle = null;
            scheduleNextUnscramblePuzzle();
        }
        hit = true;
    }

    if (!hit) {
        await message.react('❌').catch(() => {});
    }
}

// ── Unscramble Duel Logic ────────────────────────────────────────────────────

function genDuelId() {
    return `duel_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
}

async function saveUnscrambleDuels() {
    const arr = [];
    for (const d of unscrambleDuels.values()) {
        if (d.status !== 'active') continue;
        arr.push({
            id: d.id,
            challengerId: d.challengerId,
            opponentId: d.opponentId,
            target: d.target,
            challengerSolves: d.challengerSolves,
            opponentSolves: d.opponentSolves,
            threadId: d.threadId,
            roundNumber: d.roundNumber,
            currentWord: d.currentWord ?? '',
            currentScrambled: d.currentScrambled ?? '',
        });
    }
    await firestoreSet('botConfig', 'unscrambleDuels', {
        duels:   JSON.stringify(arr),
        savedAt: new Date().toISOString(),
    });
}

async function restoreUnscrambleDuels() {
    try {
        const data = await firestoreGet('botConfig', 'unscrambleDuels');
        if (!data || !data.duels) return;
        const arr = JSON.parse(data.duels);
        if (!arr.length) return;

        for (const saved of arr) {
            const duel = {
                id: saved.id,
                challengerId: saved.challengerId,
                opponentId: saved.opponentId,
                target: Number(saved.target),
                challengerSolves: Number(saved.challengerSolves),
                opponentSolves: Number(saved.opponentSolves),
                threadId: saved.threadId,
                roundNumber: Number(saved.roundNumber) || 1,
                currentWord: saved.currentWord || null,
                currentScrambled: saved.currentScrambled || null,
                status: 'active',
                wordTimer: null,
            };
            unscrambleDuels.set(duel.id, duel);

            const thread = await client.channels.fetch(duel.threadId).catch(() => null);
            if (!thread) {
                console.log(`[BeastBot] ⚔️ Duel ${duel.id} — thread gone on restore, ending by score`);
                await endDuel(duel, null, true).catch(() => {});
                continue;
            }

            await thread.send({ embeds: [{
                color: 0x5865f2,
                description: `🔄 **Bot restarted** — your duel is back!\n\n**Score:** <@${duel.challengerId}> **${duel.challengerSolves}** — **${duel.opponentSolves}** <@${duel.opponentId}>`,
            }] }).catch(() => {});

            if (duel.currentWord) {
                await thread.send({ embeds: [{
                    color: 0xff9900,
                    title: `🔤 Round ${duel.roundNumber} — Still Active`,
                    description: `## \`${duel.currentScrambled.toUpperCase()}\`\n\nFirst to unscramble it gets the point!`,
                    footer: { text: `First to ${duel.target} wins • 5 min per word` },
                    timestamp: new Date().toISOString(),
                }] }).catch(() => {});
                startWordTimer(duel, duel.currentWord);
            } else {
                setTimeout(() => duelPostNextWord(duel).catch(() => {}), 2000);
            }

            console.log(`[BeastBot] ⚔️ Duel ${duel.id} restored — score: ${duel.challengerSolves}-${duel.opponentSolves}, round: ${duel.roundNumber}`);
        }
    } catch (e) {
        console.error('[BeastBot] Failed to restore unscramble duels:', e.message);
    }
}

function startWordTimer(duel, word) {
    if (duel.wordTimer) clearTimeout(duel.wordTimer);
    duel.wordTimer = setTimeout(async () => {
        if (duel.status !== 'active' || duel.currentWord !== word) return;
        duel.currentWord = null;
        duel.currentScrambled = null;
        duel.roundNumber++;
        const t = await client.channels.fetch(duel.threadId).catch(() => null);
        if (t) {
            await t.send({ embeds: [{
                color: 0x888888,
                description: `⏱️ Time's up! The word was **${word}**. No point awarded — next word incoming...`,
            }] }).catch(() => {});
        }
        saveUnscrambleDuels().catch(() => {});
        setTimeout(() => duelPostNextWord(duel).catch(() => {}), 2000);
    }, 5 * 60 * 1000);
}

async function duelPostNextWord(duel) {
    const thread = await client.channels.fetch(duel.threadId).catch(() => null);
    if (!thread) { await endDuel(duel, null, true); return; }

    duel.roundNumber++;
    const word      = pickRandomWord();
    const scrambled = scrambleWord(word);
    duel.currentWord      = word;
    duel.currentScrambled = scrambled;

    await thread.send({ embeds: [{
        color: 0xff9900,
        title: `🔤 Round ${duel.roundNumber}`,
        description: `## \`${scrambled.toUpperCase()}\`\n\nFirst to unscramble it gets the point!\n\n**Score:** <@${duel.challengerId}> **${duel.challengerSolves}** — **${duel.opponentSolves}** <@${duel.opponentId}>`,
        footer: { text: `First to ${duel.target} wins • 5 min per word` },
        timestamp: new Date().toISOString(),
    }] }).catch(() => {});

    saveUnscrambleDuels().catch(() => {});
    startWordTimer(duel, word);
}

async function handleDuelMessage(message, duel) {
    if (message.author.bot) return;
    if (message.author.id !== duel.challengerId && message.author.id !== duel.opponentId) return;
    if (!duel.currentWord) return;

    const guess = message.content.trim().toLowerCase();
    if (/\s/.test(guess)) return;

    if (guess !== duel.currentWord) {
        await message.react('❌').catch(() => {});
        return;
    }

    // Claim the word synchronously before any await so a simultaneous correct
    // guess from the other player sees null and bails out at the top-level check.
    const solvedWord = duel.currentWord;
    duel.currentWord = null;
    duel.currentScrambled = null;
    if (duel.wordTimer) { clearTimeout(duel.wordTimer); duel.wordTimer = null; }

    const uid = message.author.id;
    if (uid === duel.challengerId) duel.challengerSolves++;
    else duel.opponentSolves++;

    await message.react('✅').catch(() => {});
    saveUnscrambleDuels().catch(() => {});

    if (duel.challengerSolves >= duel.target || duel.opponentSolves >= duel.target) {
        await message.channel.send({ embeds: [{
            color: 0x00cc44,
            description: `✅ <@${uid}> got it! The word was **${solvedWord}**.`,
        }] }).catch(() => {});
        await endDuel(duel, uid, false);
    } else {
        await message.channel.send({ embeds: [{
            color: 0x00cc44,
            description: `✅ <@${uid}> got it! The word was **${solvedWord}**.\n\n**Score:** <@${duel.challengerId}> **${duel.challengerSolves}** — **${duel.opponentSolves}** <@${duel.opponentId}>`,
        }] }).catch(() => {});
        setTimeout(() => duelPostNextWord(duel).catch(() => {}), 2000);
    }
}

async function endDuel(duel, winnerId, timedOut) {
    if (duel.status === 'done') return;
    duel.status = 'done';
    if (duel.wordTimer) { clearTimeout(duel.wordTimer); duel.wordTimer = null; }

    const isTie = duel.challengerSolves === duel.opponentSolves && !winnerId;
    const finalWinner = winnerId || (duel.challengerSolves > duel.opponentSolves ? duel.challengerId : duel.opponentSolves > duel.challengerSolves ? duel.opponentId : null);
    const loserId = finalWinner === duel.challengerId ? duel.opponentId : duel.challengerId;

    const thread = await client.channels.fetch(duel.threadId).catch(() => null);
    if (thread) {
        await thread.send({ embeds: [{
            color: isTie ? 0x888888 : 0xffd700,
            title: isTie ? '🤝 It\'s a Tie!' : '🏆 Game Over!',
            description: isTie
                ? `Dead even at **${duel.challengerSolves}**–**${duel.opponentSolves}**! Great match, both of you!`
                : `**<@${finalWinner}> wins!** 🎉\n\n**Final Score:** <@${duel.challengerId}> **${duel.challengerSolves}** — **${duel.opponentSolves}** <@${duel.opponentId}>\n\nResults are being posted in <#${UNSCRAMBLE_CHANNEL_ID}>. This thread will be deleted shortly.`,
        }] }).catch(() => {});
        await new Promise(r => setTimeout(r, 5000));
        await thread.delete().catch(() => {});
    }

    const channel = await client.channels.fetch(UNSCRAMBLE_CHANNEL_ID).catch(() => null);
    if (channel) {
        await channel.send({ embeds: [{
            color: isTie ? 0x888888 : 0xffd700,
            title: '⚔️ 1v1 Unscramble Duel — Results',
            description: isTie
                ? `<@${duel.challengerId}> vs <@${duel.opponentId}> — **It's a tie!** Both finished **${duel.challengerSolves}**–**${duel.opponentSolves}**. Well played!`
                : `🏆 <@${finalWinner}> defeated <@${loserId}> in a 1v1 duel!\n\n**Final Score:** <@${duel.challengerId}> **${duel.challengerSolves}** — **${duel.opponentSolves}** <@${duel.opponentId}>`,
            footer: { text: `First to ${duel.target} wins` },
            timestamp: new Date().toISOString(),
        }] }).catch(() => {});
    }

    unscrambleDuels.delete(duel.id);
    saveUnscrambleDuels().catch(() => {});
    console.log(`[BeastBot] ⚔️ Duel ${duel.id} ended — winner: ${finalWinner ?? 'tie'}`);
}

function buildUnscrambleLbPayload(view) {
    const medals    = ['🥇', '🥈', '🥉'];
    const weekKey   = getISOWeekKey();
    const monday    = weekKeyToMonday(weekKey);
    const sunday    = monday ? new Date(monday.getTime() + 6 * 86400000) : null;
    const weekRange = monday && sunday
        ? `${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${sunday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
        : weekKey;
    const fmtLines = (entries, label) => entries.length
        ? entries.slice(0, 8).map(([uid, s], i) => `${medals[i] || `**${i + 1}.**`} <@${uid}> — **${s}** ${label}${s === 1 ? '' : 's'}`).join('\n')
        : '*No scores yet*';

    const weekRegEntries = [...unscrambleWeeklyScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const weekExpEntries = [...unscrambleExpertWeeklyScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const allRegEntries  = [...unscrambleScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const allExpEntries  = [...unscrambleExpertScores.entries()].filter(([, s]) => s > 0).sort(([, a], [, b]) => b - a);
    const roleHolderText = unscramblerOfWeekId ? `👑 Current **Unscrambler of the Week:** <@${unscramblerOfWeekId}>\n\n` : '';

    const isWeek = view === 'week';
    const embed = isWeek
        ? {
            color: 0xff9900,
            title: '📅 This Week\'s Leaderboard',
            description: roleHolderText || undefined,
            fields: [
                { name: '🟠 Regular Solves', value: fmtLines(weekRegEntries, 'solve'), inline: true },
                { name: '🔴 Expert Solves',  value: fmtLines(weekExpEntries, 'solve'), inline: true },
            ],
            footer: { text: `Week: ${weekRange} · Resets Monday midnight UTC · Winner gets Unscrambler of the Week role` },
            timestamp: new Date().toISOString(),
        }
        : {
            color: 0x5865f2,
            title: '🏆 All-Time Leaderboard',
            fields: [
                { name: '🟠 Regular Solves', value: fmtLines(allRegEntries, 'solve'), inline: true },
                { name: '🔴 Expert Solves',  value: fmtLines(allExpEntries, 'solve'), inline: true },
            ],
            footer: { text: 'All-time totals since launch' },
            timestamp: new Date().toISOString(),
        };

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('usclb:week')
            .setLabel('📅 This Week')
            .setStyle(isWeek ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('usclb:alltime')
            .setLabel('🏆 All-Time')
            .setStyle(!isWeek ? ButtonStyle.Primary : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('usclb:close')
            .setLabel('✕ Close')
            .setStyle(ButtonStyle.Danger),
    );
    return { embeds: [embed], components: [row] };
}


// ── Imposter Game Logic ───────────────────────────────────────────────────────

function impCleanup(game) {
    if (!game) return;
    if (game.lobbyTimer) clearTimeout(game.lobbyTimer);
    for (const uid of game.players.keys()) imposterPlayerMap.delete(uid);
    imposterGames.delete(game.channelId);
}

function impIsHost(interaction, game) {
    return interaction.user.id === game.hostId ||
           interaction.user.id === OWNER_DISCORD_ID ||
           interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
}

// Auto-deletes the ephemeral reply after delayMs
async function impReply(interaction, content, delayMs = 8000) {
    await interaction.editReply({ content });
    setTimeout(() => interaction.deleteReply().catch(() => {}), delayMs);
}

function impLobbyEmbed(game) {
    const playerList = [...game.players.values()].map(p => `▸ ${p.name}`).join('\n') || '*No players yet — be the first!*';
    return {
        color: 0xff4444,
        title: '🔴  THE IMPOSTER  —  LOBBY',
        description: [
            '**How it works:**',
            'Everyone gets the **same question** via DM — except the **Imposter**, who gets a completely different question.',
            'Submit your answer privately, then explain yourself out loud. Can you spot who answered something else?',
            '',
            '**Flow:**  Join → Answer (DMs) → Host reveals → Everyone explains → Vote',
        ].join('\n'),
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: `👥  Players  (${game.players.size} / ${IMP_MAX_PLAYERS})`, value: playerList },
            { name: '​', value: `Minimum to start: **${IMP_MIN_PLAYERS} players**` },
        ],
        footer: { text: '⏱  Lobby closes in 15 minutes' },
    };
}

function impLobbyComponents() {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('imp:join').setLabel('Join Game').setStyle(ButtonStyle.Primary).setEmoji('🙋'),
        new ButtonBuilder().setCustomId('imp:start').setLabel('Start Game').setStyle(ButtonStyle.Success).setEmoji('▶️'),
        new ButtonBuilder().setCustomId('imp:end').setLabel('Cancel').setStyle(ButtonStyle.Danger).setEmoji('✖️'),
    );
    return [row];
}

function impAnswerEmbed(game) {
    const done = [...game.players.values()].filter(p => p.answer !== null).length;
    const list = [...game.players.values()]
        .map(p => p.answer !== null ? `✅  ${p.name}` : `⏳  ${p.name}`)
        .join('\n');
    return {
        color: 0xf59e0b,
        title: '✏️  ANSWER PHASE',
        description: '**Check your DMs!** Your question is waiting.\nPress the button below to submit your answer — it stays hidden until the host reveals everything.',
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: `📋  Progress — ${done} / ${game.players.size} answered`, value: list },
        ],
        footer: { text: 'Host will reveal all answers when ready' },
    };
}

function impAnswerComponents() {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('imp:answer').setLabel('Submit Answer').setStyle(ButtonStyle.Primary).setEmoji('✏️'),
    );
    return [row];
}

function impHostRevealComponents() {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('imp:reveal').setLabel('Reveal Answers').setStyle(ButtonStyle.Success).setEmoji('🔍'),
        new ButtonBuilder().setCustomId('imp:end').setLabel('End Game').setStyle(ButtonStyle.Danger).setEmoji('✖️'),
    );
    return [row];
}

function impRevealedEmbed(game) {
    const answers = [...game.players.entries()]
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([, p]) => `**${p.name}**\n> ${p.answer || '*— no answer submitted —*'}`)
        .join('\n\n');
    const order = [...game.players.entries()]
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([, p], i) => `**${i + 1}.** ${p.name}`)
        .join('  ·  ');
    return {
        color: 0x60a5fa,
        title: '🔍  ANSWERS REVEALED',
        fields: [
            { name: '❓  The Real Question', value: `> ${game.realQuestion}` },
            { name: '​', value: '─────────────────────────────' },
            { name: '💬  Everyone\'s Answers', value: answers || '*No answers submitted*' },
            { name: '​', value: '─────────────────────────────' },
            { name: '🎙️  Explanation Order', value: order || '*—*' },
        ],
        footer: { text: 'Each player: explain your answer!  •  Host starts voting when ready' },
    };
}

function impRevealedComponents() {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('imp:startvote').setLabel('Start Voting').setStyle(ButtonStyle.Success).setEmoji('🗳️'),
        new ButtonBuilder().setCustomId('imp:end').setLabel('End Game').setStyle(ButtonStyle.Danger).setEmoji('✖️'),
    );
    return [row];
}

function impVoteEmbed(game) {
    const votes = [...game.players.values()].filter(p => p.vote !== null).length;
    const tally = new Map();
    for (const [, p] of game.players) {
        if (p.vote) tally.set(p.vote, (tally.get(p.vote) || 0) + 1);
    }
    const voteList = [...game.players.entries()]
        .map(([uid, p]) => {
            const count = tally.get(uid) || 0;
            return count > 0 ? `${p.name}  ·  ${'🔵'.repeat(count)} ${count}` : `${p.name}  ·  —`;
        })
        .join('\n');
    return {
        color: 0xa855f7,
        title: '🗳️  VOTE  —  Who was the Imposter?',
        description: 'Click a name below — one vote each. Who do you think got the **different question?**',
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: `📊  Votes Cast — ${votes} / ${game.players.size}`, value: voteList || '—' },
        ],
        footer: { text: 'Host can force-reveal at any time, or wait for everyone to vote' },
    };
}

function impPlayAgainComponents() {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('imp:playagain').setLabel('Play Again').setStyle(ButtonStyle.Success).setEmoji('🔄'),
        new ButtonBuilder().setCustomId('imp:endsession').setLabel('End Session').setStyle(ButtonStyle.Secondary).setEmoji('🏁'),
    );
    return [row];
}

function impVoteComponents(game) {
    const players = [...game.players.entries()];
    const rows = [];
    const buttons = players.map(([uid, p]) =>
        new ButtonBuilder().setCustomId(`imp:vote:${uid}`).setLabel(p.name).setStyle(ButtonStyle.Secondary)
    );
    buttons.push(new ButtonBuilder().setCustomId('imp:showresult').setLabel('Reveal Imposter').setStyle(ButtonStyle.Danger).setEmoji('🔎'));
    for (let i = 0; i < buttons.length; i += 5) {
        rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
    }
    return rows;
}

async function impTallyAndReveal(game, channel) {
    if (game.phase !== 'vote') return;
    game.phase = 'ended';

    const imposter = game.players.get(game.impostorId);
    const tally = new Map();
    for (const [, p] of game.players) {
        if (!p.vote) continue;
        tally.set(p.vote, (tally.get(p.vote) || 0) + 1);
    }

    const voteResults = [...game.players.entries()]
        .map(([uid, p]) => ({ name: p.name, votes: tally.get(uid) || 0, isImp: uid === game.impostorId }))
        .sort((a, b) => b.votes - a.votes)
        .map(r => `${r.isImp ? '🔴' : '⬜'} **${r.name}** — ${r.votes} vote${r.votes === 1 ? '' : 's'}`)
        .join('\n');

    let topVotes = 0; let topId = null; let tie = false;
    for (const [uid, count] of tally) {
        if (count > topVotes) { topVotes = count; topId = uid; tie = false; }
        else if (count === topVotes) { tie = true; }
    }
    const guessedRight = !tie && topId === game.impostorId;

    const outcomeText = guessedRight
        ? `✅  The crew correctly identified **${imposter?.name}** as the Imposter!`
        : tie
            ? `😅  It was a tie — nobody was eliminated! The Imposter slipped through!`
            : `😈  The crew voted out **${game.players.get(topId)?.name}** — but they were innocent! The Imposter escaped!`;

    const embed = {
        color: guessedRight ? 0x4ade80 : 0xff4444,
        title: guessedRight ? '🎉  THE CREW GOT THEM!' : '💀  THE IMPOSTER GOT AWAY!',
        description: outcomeText,
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: '🔴  The Imposter was', value: `**${imposter?.name}**`, inline: true },
            { name: '​', value: '​', inline: true },
            { name: '​', value: '​', inline: true },
            { name: '❓  Real Question (everyone else)', value: `> ${game.realQuestion}` },
            { name: '🔀  Imposter\'s Question', value: `> ${game.altQuestion}` },
            { name: '​', value: '─────────────────────────────' },
            { name: '📊  Vote Results', value: voteResults || '*No votes cast*' },
        ],
        footer: { text: 'Use the buttons below to play again or wrap up!' },
    };

    try {
        const msg = await channel.messages.fetch(game.gameMsgId).catch(() => null);
        if (msg) await msg.edit({ embeds: [embed], components: impPlayAgainComponents() });
        else await channel.send({ embeds: [embed], components: impPlayAgainComponents() });
    } catch (_) { try { await channel.send({ embeds: [embed], components: impPlayAgainComponents() }); } catch (__) {} }

    impCleanup(game);
}

async function impEndGame(game, channel, byName) {
    game.phase = 'ended';

    const embed = {
        color: 0x6b7280,
        title: '🚫  GAME ENDED',
        description: byName ? `Game ended by **${byName}**.` : 'Game cancelled — lobby timed out.',
        footer: { text: 'Run /imposter start to play again!' },
    };
    try {
        const msg = await channel.messages.fetch(game.gameMsgId).catch(() => null);
        if (msg) await msg.edit({ embeds: [embed], components: [] });
        else await channel.send({ embeds: [embed] });
    } catch (_) { try { await channel.send({ embeds: [embed] }); } catch (__) {} }

    impCleanup(game);
}

// ── Traitors Game Logic ───────────────────────────────────────────────────────

// ─ A. Helpers ────────────────────────────────────────────────────────────────

function trtIsHost(interaction, game) {
    return interaction.user.id === game.hostId ||
           interaction.user.id === OWNER_DISCORD_ID ||
           interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
}

function trtUpdateRoleSets(game) {
    game.traitorIds  = new Set();
    game.faithfulIds = new Set();
    for (const [uid, p] of game.players) {
        if (!p.alive) continue;
        if (p.role === 'traitor')  game.traitorIds.add(uid);
        if (p.role === 'faithful') game.faithfulIds.add(uid);
    }
}

function trtAliveCount(game) {
    let n = 0;
    for (const p of game.players.values()) if (p.alive) n++;
    return n;
}

function trtLivingPlayers(game) {
    return [...game.players.entries()].filter(([, p]) => p.alive);
}

function trtPickRandomFrom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function trtCanRecruit(game) {
    return game.options.recruitmentTwist &&
           game.traitorIds.size === 1 &&
           trtAliveCount(game) >= 4 &&
           game.round > 1;
}

function trtClearDiscussionWarnings(game) {
    for (const t of game.discussionWarningTimers) clearTimeout(t);
    game.discussionWarningTimers = [];
}

function trtCleanup(game) {
    if (!game) return;
    if (game.lobbyTimer)  clearTimeout(game.lobbyTimer);
    if (game.phaseTimer)  clearTimeout(game.phaseTimer);
    if (game.recruitTimer) clearTimeout(game.recruitTimer);
    trtClearDiscussionWarnings(game);
    for (const uid of game.players.keys()) traitorPlayerMap.delete(uid);
    traitorGames.delete(game.channelId);
}

async function trtReply(interaction, content, delayMs = 8000) {
    await interaction.editReply({ content });
    setTimeout(() => interaction.deleteReply().catch(() => {}), delayMs);
}

// Deletes the old host-controls message and posts a fresh one at the bottom.
// Pass content=null to delete only (no new message).
async function trtUpdateHostMsg(game, channel, content, components) {
    if (game.hostMsgId) {
        try {
            const old = await channel.messages.fetch(game.hostMsgId).catch(() => null);
            if (old) await old.delete().catch(() => {});
        } catch (_) {}
        game.hostMsgId = null;
    }
    if (content === null) return;
    try {
        const msg = await channel.send({ content, components });
        game.hostMsgId = msg.id;
    } catch (_) {}
}

// ─ B. Embed Builders ─────────────────────────────────────────────────────────

function trtLobbyEmbed(game) {
    const playerList = trtLivingPlayers(game).map(([, p]) => `▸ ${p.name}`).join('\n') ||
                       [...game.players.values()].map(p => `▸ ${p.name}`).join('\n') ||
                       '*No players yet — be the first!*';
    const opts = [
        `${game.options.hiddenRoleReveal ? '✅' : '⬜'} Hidden Role Reveal (roles shown only at game end)`,
        `${game.options.shieldChallenge  ? '✅' : '⬜'} Shield Challenge (one Faithful is secretly shielded each night)`,
        `${game.options.recruitmentTwist ? '✅' : '⬜'} Recruitment Twist (lone Traitor may recruit a Faithful)`,
    ].join('\n');
    return {
        color: 0x1a0a2e,
        title: '🗡️  THE TRAITORS  —  LOBBY',
        description: [
            'A social deduction game inspired by **The Traitors**.',
            'Traitors hunt Faithfuls by night. Faithfuls banish suspects by day.',
            'Can the table root out the Traitors before it\'s too late?',
        ].join('\n'),
        fields: [
            { name: `👥 Players (${game.players.size} / ${TRT_MAX_PLAYERS})`, value: playerList },
            { name: '⚙️ Options', value: opts },
            { name: '​', value: `Min to start: **${TRT_MIN_PLAYERS}** · Max: **${TRT_MAX_PLAYERS}**` },
        ],
        footer: { text: '⏱  Lobby closes in 15 minutes if not started' },
    };
}

function trtNightEmbed(game) {
    return {
        color: 0x0d0d0d,
        title: `🌙  NIGHT ${game.round}`,
        description: TRT_TEXT.CASTLE_SLEEPS,
        fields: [
            { name: '🗡️ Traitors', value: 'The Traitors are deciding their target...' },
        ],
        footer: { text: 'Traitors: check your DMs' },
    };
}

function trtMorningEmbed(game, outcome, victimId) {
    if (outcome === 'murder' && victimId) {
        const victim = game.players.get(victimId);
        const roleReveal = (!game.options.hiddenRoleReveal && victim)
            ? `\n*(${victim.name} was ${victim.role === 'traitor' ? 'a **TRAITOR**' : '**FAITHFUL**'})*`
            : '';
        return {
            color: 0xf97316,
            title: `🌅  MORNING — ROUND ${game.round}`,
            description: TRT_TEXT.FOUND_DEAD(victim?.name || 'Unknown') + roleReveal,
        };
    }
    if (outcome === 'shield') {
        return {
            color: 0x22c55e,
            title: `🌅  MORNING — ROUND ${game.round}`,
            description: '🥇 The Traitors struck — but a shield protected their target! **The castle is safe.**',
        };
    }
    return {
        color: 0x22c55e,
        title: `🌅  MORNING — ROUND ${game.round}`,
        description: TRT_TEXT.CASTLE_SAFE,
    };
}

function trtDiscussionEmbed(game, secondsLeft) {
    const alive = trtLivingPlayers(game).map(([, p]) => `▸ ${p.name}`).join('\n') || '*none*';
    const mins  = Math.floor(secondsLeft / 60);
    const secs  = secondsLeft % 60;
    return {
        color: 0x3b82f6,
        title: `⚖️  ROUND TABLE — ROUND ${game.round}`,
        description: TRT_TEXT.DISCUSSION_START,
        fields: [
            { name: '👥 Still in the game', value: alive },
            { name: '⏳ Time remaining', value: `${mins}m ${secs}s`, inline: true },
        ],
        footer: { text: 'Discuss who you think is a Traitor, then vote to banish.' },
    };
}

function trtBanishmentVoteEmbed(game) {
    const living  = trtLivingPlayers(game);
    const voted   = living.filter(([uid]) =>  game.banishmentVotes.has(uid)).map(([, p]) => `✅ ${p.name}`).join('\n') || '—';
    const waiting = living.filter(([uid]) => !game.banishmentVotes.has(uid)).map(([, p]) => `⏳ ${p.name}`).join('\n') || '—';
    return {
        color: 0x7c3aed,
        title: `🗳️  BANISHMENT VOTE — ROUND ${game.round}`,
        description: 'Use the dropdown to vote who you think is a Traitor. Votes are hidden until results are revealed.',
        fields: [
            { name: `✅ Voted (${game.banishmentVotes.size})`, value: voted, inline: true },
            { name: `⏳ Still deciding (${living.length - game.banishmentVotes.size})`, value: waiting, inline: true },
        ],
        footer: { text: 'Voting auto-closes when everyone has voted' },
    };
}

function trtBanishmentResultEmbed(game, banishedId, wasTie) {
    if (wasTie) {
        return {
            color: 0x6b7280,
            title: `🤝  DEADLOCK — ROUND ${game.round}`,
            description: TRT_TEXT.DEADLOCK,
        };
    }
    const target   = game.players.get(banishedId);
    const roleText = game.options.hiddenRoleReveal ? '' : ` — they were **${target?.role === 'traitor' ? 'a TRAITOR 🗡️' : 'FAITHFUL 🛡️'}**`;
    // Group voters by their chosen target
    const grouped = {};
    for (const [voterId, targetUserId] of game.banishmentVotes) {
        if (!grouped[targetUserId]) grouped[targetUserId] = [];
        grouped[targetUserId].push(game.players.get(voterId)?.name || voterId);
    }
    const voteSummary = Object.entries(grouped)
        .sort(([, a], [, b]) => b.length - a.length)
        .map(([uid, voters]) => `**${game.players.get(uid)?.name || uid}** (${voters.length}) ← ${voters.join(', ')}`)
        .join('\n') || '*none*';
    return {
        color: 0xdc2626,
        title: `🪓  BANISHED — ROUND ${game.round}`,
        description: TRT_TEXT.BANISHED(target?.name || 'Unknown') + roleText,
        fields: [{ name: '📊 Votes', value: voteSummary }],
    };
}

function trtWinEmbed(game, winner) {
    const playerLines = [...game.players.values()]
        .map(p => `${p.alive ? '🟢' : '💀'} **${p.name}** — ${p.role === 'traitor' ? '🗡️ Traitor' : '🛡️ Faithful'}`)
        .join('\n') || '*none*';
    const murders     = game.log.murders.map(e => `Round ${e.round}: **${e.victimName}** (${e.victimRole})`).join('\n') || '*none*';
    const banishments = game.log.banishments.map(e => `Round ${e.round}: **${e.targetName}** (${e.targetRole}, ${e.votes} votes)`).join('\n') || '*none*';
    return {
        color: winner === 'faithful' ? 0x22c55e : 0x7c0a02,
        title: winner === 'faithful' ? `🏆  FAITHFULS WIN! — Round ${game.round}` : `🗡️  TRAITORS WIN! — Round ${game.round}`,
        description: winner === 'faithful' ? TRT_TEXT.FAITHFUL_WIN : TRT_TEXT.TRAITOR_WIN,
        fields: [
            { name: '👥 All Players', value: playerLines },
            { name: '🩸 Murders', value: murders },
            { name: '🪓 Banishments', value: banishments },
        ],
        footer: { text: 'Run /traitors start to play again!' },
    };
}

function trtStatusEmbed(game) {
    const phaseLabels = { lobby: 'Lobby', night: 'Night', morning: 'Morning', discussion: 'Discussion', vote: 'Vote', ended: 'Ended' };
    const alive = trtLivingPlayers(game).map(([, p]) => `▸ ${p.name}`).join('\n') || '*none*';
    return {
        color: 0x1a0a2e,
        title: '🗡️  Traitors — Status',
        fields: [
            { name: '📍 Phase', value: phaseLabels[game.phase] || game.phase, inline: true },
            { name: '🔄 Round', value: String(game.round), inline: true },
            { name: '👥 Living Players', value: alive },
        ],
    };
}

// ─ C. Component Builders ─────────────────────────────────────────────────────

function trtLobbyComponents(game) {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trt:join').setLabel('Join').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('trt:leave').setLabel('Leave').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('trt:start').setLabel('Start Game').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('trt:stop').setLabel('End Lobby').setStyle(ButtonStyle.Danger),
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('trt:opt:hidden')
            .setLabel(`${game.options.hiddenRoleReveal ? '✅' : '⬜'} Hidden Roles`)
            .setStyle(game.options.hiddenRoleReveal ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('trt:opt:shield')
            .setLabel(`${game.options.shieldChallenge ? '✅' : '⬜'} Shield`)
            .setStyle(game.options.shieldChallenge ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId('trt:opt:recruit')
            .setLabel(`${game.options.recruitmentTwist ? '✅' : '⬜'} Recruit`)
            .setStyle(game.options.recruitmentTwist ? ButtonStyle.Success : ButtonStyle.Secondary),
    );
    return [row1, row2];
}

function trtHostNightComponents(recruitPending = false) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('trt:resolvenight')
            .setLabel('Resolve Night')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(recruitPending),
    )];
}

function trtHostDiscussionComponents() {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trt:skipdisc').setLabel('Skip Discussion').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('trt:stop').setLabel('End Game').setStyle(ButtonStyle.Danger),
    )];
}

function trtHostVoteComponents() {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trt:revealvote').setLabel('Reveal Result').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('trt:stop').setLabel('End Game').setStyle(ButtonStyle.Danger),
    )];
}

function trtNightVoteSelectMenu(game) {
    const canRecruit = trtCanRecruit(game);
    const targets    = trtLivingPlayers(game).filter(([uid]) => !game.traitorIds.has(uid));
    const options    = [];
    for (const [uid, p] of targets) {
        options.push(new StringSelectMenuOptionBuilder()
            .setLabel(`Murder: ${p.name}`)
            .setValue(`murder:${uid}`)
            .setDescription('Eliminate this player tonight')
            .setEmoji('🗡️'));
    }
    if (canRecruit) {
        for (const [uid, p] of targets) {
            options.push(new StringSelectMenuOptionBuilder()
                .setLabel(`Recruit: ${p.name}`)
                .setValue(`recruit:${uid}`)
                .setDescription('Offer this player a place as a Traitor')
                .setEmoji('🤝'));
        }
    }
    const menu = new StringSelectMenuBuilder()
        .setCustomId('trt:nightvote')
        .setPlaceholder('Choose your action for tonight...')
        .addOptions(options.slice(0, 25));
    return [new ActionRowBuilder().addComponents(menu)];
}

function trtBanishmentVoteSelectMenu(game) {
    const options = trtLivingPlayers(game).map(([uid, p]) =>
        new StringSelectMenuOptionBuilder()
            .setLabel(p.name)
            .setValue(uid)
            .setDescription('Vote to banish this player')
            .setEmoji('🗳️')
    );
    const menu = new StringSelectMenuBuilder()
        .setCustomId('trt:banvote')
        .setPlaceholder('Select who you think is a Traitor...')
        .addOptions(options.slice(0, 25));
    return [new ActionRowBuilder().addComponents(menu)];
}

function trtRecruitResponseComponents() {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trt:recruit:accept').setLabel('Accept').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('trt:recruit:decline').setLabel('Decline').setStyle(ButtonStyle.Danger),
    )];
}

// ─ D. Phase Functions ─────────────────────────────────────────────────────────

async function trtUpdateStatusEmbed(game, channel) {
    const embed = trtStatusEmbed(game);
    if (game.statusMsgId) {
        try {
            const msg = await channel.messages.fetch(game.statusMsgId).catch(() => null);
            if (msg) { await msg.edit({ embeds: [embed] }); return; }
        } catch (_) {}
    }
    const msg = await channel.send({ embeds: [embed] }).catch(() => null);
    if (msg) game.statusMsgId = msg.id;
}

async function trtPostGameLog(game, winner, channel) {
    try {
        const logChannel = await client.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
        if (!logChannel) return;
        const murders     = game.log.murders.map(e => `R${e.round}: ${e.victimName} (${e.victimRole})`).join('\n') || 'none';
        const banishments = game.log.banishments.map(e => `R${e.round}: ${e.targetName} (${e.targetRole}, ${e.votes}v)`).join('\n') || 'none';
        const recruitments = game.log.recruitments.map(e => `R${e.round}: ${e.recruiterName} → ${e.targetName} (${e.accepted ? 'accepted' : 'declined'})`).join('\n') || 'none';
        await logChannel.send({ embeds: [{
            color: 0x1a0a2e,
            title: `🗡️ Traitors Game Log — ${winner === 'faithful' ? 'Faithfuls Win' : winner === 'traitors' ? 'Traitors Win' : 'Game Ended'}`,
            fields: [
                { name: 'Rounds', value: String(game.round), inline: true },
                { name: 'Players', value: String(game.players.size), inline: true },
                { name: 'Murders', value: murders },
                { name: 'Banishments', value: banishments },
                { name: 'Recruitments', value: recruitments },
            ],
            timestamp: new Date().toISOString(),
        }] });
    } catch (_) {}
}

async function trtEndGame(game, channel, winner, forcedBy) {
    game.phase = 'ended';
    const embed = trtWinEmbed(game, winner);
    if (forcedBy) embed.description = `*(Game ended by ${forcedBy})*`;
    await channel.send({ embeds: [embed] }).catch(() => {});

    await trtPostGameLog(game, winner, channel);
    trtCleanup(game);
}

async function trtCheckWin(game, channel) {
    trtUpdateRoleSets(game);
    if (game.traitorIds.size === 0) {
        await trtEndGame(game, channel, 'faithful', null);
        return 'faithful';
    }
    if (game.traitorIds.size >= game.faithfulIds.size) {
        await trtEndGame(game, channel, 'traitors', null);
        return 'traitors';
    }
    if (trtAliveCount(game) < 3) {
        await trtEndGame(game, channel, 'faithful', null);
        return 'faithful';
    }
    return null;
}

async function trtAssignShield(game) {
    const faithfuls = [...game.faithfulIds];
    if (faithfuls.length === 0) return;
    const shieldId = trtPickRandomFrom(faithfuls);
    game.shieldedPlayerId = shieldId;
    try {
        const user = await client.users.fetch(shieldId);
        await user.send({ embeds: [{ color: 0xffd700, title: '🥇 You are Shielded Tonight', description: TRT_TEXT.DM_SHIELD }] });
    } catch (_) {}
}

async function trtDmTraitorVote(game, traitorId) {
    try {
        const user = await client.users.fetch(traitorId);
        const components = trtNightVoteSelectMenu(game);
        const canRecruit = trtCanRecruit(game);
        await user.send({
            embeds: [{
                color: 0x7c0a02,
                title: `🗡️ Night ${game.round} — Choose Your Action`,
                description: canRecruit
                    ? 'You may **Murder** a Faithful to eliminate them, or **Recruit** one to bring them to your side.'
                    : 'Choose a Faithful to **Murder** tonight.',
                footer: { text: 'Your vote is anonymous. Choose wisely.' },
            }],
            components,
        });
    } catch (_) {
        game.dmFailedIds.add(traitorId);
    }
}

async function trtStartNight(game, channel) {
    game.phase           = 'night';
    game.nightVotes      = new Map();
    game.nightMurdered   = null;
    game.shieldedPlayerId = null;
    game.recruitPending  = false;
    game.recruitTarget   = null;
    game.dmFailedIds     = new Set();

    const msg = await channel.send({ embeds: [trtNightEmbed(game)] }).catch(() => null);
    if (msg) game.statusMsgId = msg.id;

    if (game.options.shieldChallenge) await trtAssignShield(game);

    for (const tid of game.traitorIds) {
        await trtDmTraitorVote(game, tid);
    }

    if (game.dmFailedIds.size > 0 && game.dmFailedIds.size >= game.traitorIds.size) {
        await trtUpdateHostMsg(game, channel, '⚠️ All Traitor DMs failed. Night will be auto-resolved safely.', []);
        setTimeout(() => trtResolveNight(game, channel).catch(() => {}), 3000);
        return;
    }

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Night ${game.round}**\nPress Resolve Night to force-resolve if traitors are AFK.`,
        trtHostNightComponents(false),
    );
}

async function trtRecruitFlow(game, channel, targetId) {
    game.recruitPending = true;
    game.recruitTarget  = targetId;

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Night ${game.round}** *(recruit offer pending)*\nWaiting for player to respond...`,
        trtHostNightComponents(true),
    );

    const traitorId   = [...game.traitorIds][0];
    const traitorName = game.players.get(traitorId)?.name || 'A Traitor';

    let dmSent = false;
    try {
        const targetUser = await client.users.fetch(targetId);
        await targetUser.send({
            embeds: [{
                color: 0x7c0a02,
                title: '🤫 A Traitor has approached you...',
                description: TRT_TEXT.DM_RECRUIT_OFFER(traitorName),
            }],
            components: trtRecruitResponseComponents(),
        });
        dmSent = true;
    } catch (_) {}

    if (!dmSent) {
        game.recruitPending = false;
        game.recruitTarget  = null;
        await trtUpdateHostMsg(game, channel,
            `**Host controls — Night ${game.round}**\nRecruit DM failed. Night resolving safely.`,
            trtHostNightComponents(false),
        );
        await trtStartMorning(game, channel, 'safe');
        return;
    }

    game.recruitTimer = setTimeout(async () => {
        if (!game.recruitPending || game.recruitTarget !== targetId) return;
        game.recruitPending = false;
        game.recruitTarget  = null;
        game.log.recruitments.push({ round: game.round, recruiterName: traitorName, targetName: game.players.get(targetId)?.name || '?', accepted: false });
        await trtUpdateHostMsg(game, channel,
            `**Host controls — Night ${game.round}**\nRecruit offer timed out. Night resolving safely.`,
            trtHostNightComponents(false),
        );
        await trtStartMorning(game, channel, 'safe');
    }, TRT_RECRUIT_MS);
}

async function trtResolveNight(game, channel) {
    if (game.phase !== 'night') return;

    if (game.nightVotes.size === 0) {
        await trtStartMorning(game, channel, 'safe');
        return;
    }

    const tally = new Map();
    for (const vote of game.nightVotes.values()) {
        const key = `${vote.action}:${vote.targetId}`;
        tally.set(key, (tally.get(key) || 0) + 1);
    }
    const maxVotes = Math.max(...tally.values());
    const winners  = [...tally.entries()].filter(([, v]) => v === maxVotes).map(([k]) => k);
    const chosen   = trtPickRandomFrom(winners);
    const [action, targetId] = chosen.split(':');

    if (action === 'recruit') {
        await trtRecruitFlow(game, channel, targetId);
        return;
    }

    // Murder
    if (targetId === game.shieldedPlayerId) {
        await trtStartMorning(game, channel, 'shield');
        return;
    }

    const victim = game.players.get(targetId);
    if (victim) {
        victim.alive = false;
        game.nightMurdered = targetId;
        trtUpdateRoleSets(game);
        game.log.murders.push({ round: game.round, victimName: victim.name, victimRole: victim.role });
    }

    const win = await trtCheckWin(game, channel);
    if (!win) await trtStartMorning(game, channel, 'murder', targetId);
}

async function trtStartMorning(game, channel, outcome, victimId = null) {
    game.phase = 'morning';
    await channel.send({ embeds: [trtMorningEmbed(game, outcome, victimId)] }).catch(() => {});

    // Remove host controls during morning (discussion phase will post fresh ones)
    await trtUpdateHostMsg(game, channel, null, []);

    // Auto-advance to discussion after 4s
    setTimeout(() => {
        if (game.phase !== 'morning') return;
        trtStartDiscussion(game, channel).catch(() => {});
    }, 4000);
}

async function trtStartDiscussion(game, channel) {
    game.phase = 'discussion';
    game.round++;

    const secondsLeft = Math.floor(TRT_DISCUSSION_MS / 1000);
    const embed = trtDiscussionEmbed(game, secondsLeft);

    const discMsg = await channel.send({ embeds: [embed] }).catch(() => null);
    if (discMsg) game.statusMsgId = discMsg.id;

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Discussion Round ${game.round}**`,
        trtHostDiscussionComponents(),
    );

    // Warning embeds
    game.discussionWarningTimers = [];
    const warnings = [
        { delay: TRT_DISCUSSION_MS - 3 * 60 * 1000, text: TRT_TEXT.DISCUSSION_3MIN, secs: 3 * 60 },
        { delay: TRT_DISCUSSION_MS - 60 * 1000,     text: TRT_TEXT.DISCUSSION_1MIN, secs: 60 },
        { delay: TRT_DISCUSSION_MS - 30 * 1000,     text: TRT_TEXT.DISCUSSION_30SEC, secs: 30 },
    ];
    for (const w of warnings) {
        if (w.delay <= 0) continue;
        game.discussionWarningTimers.push(setTimeout(async () => {
            if (game.phase !== 'discussion') return;
            try {
                const msg = await channel.messages.fetch(game.statusMsgId).catch(() => null);
                if (msg) await msg.edit({ embeds: [trtDiscussionEmbed(game, w.secs)] });
            } catch (_) {}
        }, w.delay));
    }

    game.phaseTimer = setTimeout(() => {
        if (game.phase !== 'discussion') return;
        trtClearDiscussionWarnings(game);
        trtStartBanishmentVote(game, channel).catch(() => {});
    }, TRT_DISCUSSION_MS);
}

async function trtStartBanishmentVote(game, channel) {
    game.phase          = 'vote';
    game.banishmentVotes = new Map();
    trtClearDiscussionWarnings(game);
    if (game.phaseTimer) { clearTimeout(game.phaseTimer); game.phaseTimer = null; }

    const embed      = trtBanishmentVoteEmbed(game);
    const selectMenu = trtBanishmentVoteSelectMenu(game);

    // Post the vote embed + select menu
    let vMsg = null;
    try {
        vMsg = await channel.send({ embeds: [embed], components: selectMenu });
        game.voteMsgId = vMsg.id;
    } catch (_) {}

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Vote Round ${game.round}**`,
        trtHostVoteComponents(),
    );

    // Auto-reveal timer
    game.phaseTimer = setTimeout(() => {
        if (game.phase !== 'vote') return;
        trtResolveBanishment(game, channel).catch(() => {});
    }, TRT_VOTE_MS);
}

async function trtResolveBanishment(game, channel) {
    if (game.phase !== 'vote') return;
    if (game.phaseTimer) { clearTimeout(game.phaseTimer); game.phaseTimer = null; }

    // Disable the vote select menu
    try {
        const vMsg = await channel.messages.fetch(game.voteMsgId).catch(() => null);
        if (vMsg) await vMsg.edit({ components: [] });
    } catch (_) {}

    // Post individual vote breakdown
    if (game.banishmentVotes.size > 0) {
        const lines = [...game.banishmentVotes.entries()]
            .map(([voterId, targetId]) => `**${game.players.get(voterId)?.name || '?'}** voted for **${game.players.get(targetId)?.name || '?'}**`)
            .join('\n');
        await channel.send({ content: `📜 **Vote breakdown:**\n${lines}` }).catch(() => {});
    }

    // Tally
    const tally = new Map();
    for (const targetId of game.banishmentVotes.values()) {
        tally.set(targetId, (tally.get(targetId) || 0) + 1);
    }

    if (tally.size === 0) {
        // No votes cast
        await channel.send({ embeds: [trtBanishmentResultEmbed(game, null, true)] }).catch(() => {});
        const win = await trtCheckWin(game, channel);
        if (!win) await trtStartNight(game, channel);
        return;
    }

    const maxVotes = Math.max(...tally.values());
    const topTargets = [...tally.entries()].filter(([, v]) => v === maxVotes).map(([k]) => k);
    const wasTie = topTargets.length > 1;

    if (wasTie) {
        await channel.send({ embeds: [trtBanishmentResultEmbed(game, null, true)] }).catch(() => {});
        const win = await trtCheckWin(game, channel);
        if (!win) await trtStartNight(game, channel);
        return;
    }

    const banishedId = topTargets[0];
    const banished   = game.players.get(banishedId);
    if (banished) {
        banished.alive = false;
        game.log.banishments.push({ round: game.round, targetName: banished.name, targetRole: banished.role, votes: maxVotes });
    }
    trtUpdateRoleSets(game);

    await channel.send({ embeds: [trtBanishmentResultEmbed(game, banishedId, false)] }).catch(() => {});

    const win = await trtCheckWin(game, channel);
    if (!win) await trtStartNight(game, channel);
}

async function trtStartGame(game, channel) {
    const playerCount  = game.players.size;
    const traitorCount = trtGetTraitorCount(playerCount);
    const playerIds    = [...game.players.keys()];

    // Shuffle and assign traitors
    for (let i = playerIds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [playerIds[i], playerIds[j]] = [playerIds[j], playerIds[i]];
    }
    const traitorIds = new Set(playerIds.slice(0, traitorCount));
    for (const [uid, p] of game.players) {
        p.role  = traitorIds.has(uid) ? 'traitor' : 'faithful';
        p.alive = true;
    }
    trtUpdateRoleSets(game);
    game.round = 0;
    game.log   = { murders: [], banishments: [], recruitments: [] };

    // DM all players their role
    const traitorNames = [...game.traitorIds].map(tid => game.players.get(tid)?.name || '?');
    const dmFailed = [];
    for (const [uid, p] of game.players) {
        try {
            const user    = await client.users.fetch(uid);
            const dmEmbed = p.role === 'traitor'
                ? { color: 0x7c0a02, title: '🗡️ Your Role: TRAITOR', description: TRT_TEXT.DM_YOU_ARE_TRAITOR(traitorNames.filter(n => n !== p.name)) }
                : { color: 0x3b82f6, title: '🛡️ Your Role: FAITHFUL', description: TRT_TEXT.DM_YOU_ARE_FAITHFUL };
            await user.send({ embeds: [dmEmbed] });
        } catch (_) {
            dmFailed.push(uid);
        }
    }

    // Remove DM-failed players
    for (const uid of dmFailed) {
        game.players.delete(uid);
        traitorPlayerMap.delete(uid);
    }
    trtUpdateRoleSets(game);

    if (dmFailed.length > 0) {
        await channel.send({ content: `⚠️ Could not DM ${dmFailed.length} player(s) — they have been removed from the game.` }).catch(() => {});
    }

    if (game.players.size < TRT_MIN_PLAYERS) {
        await channel.send({ content: '❌ Not enough players after DM failures. Game cancelled.' }).catch(() => {});
        trtCleanup(game);
        return;
    }
    if (game.traitorIds.size === 0) {
        await channel.send({ content: '❌ All Traitors failed to receive DMs. Game cancelled.' }).catch(() => {});
        trtCleanup(game);
        return;
    }

    await trtUpdateHostMsg(game, channel, '**Host controls — loading...**', []);

    await trtStartNight(game, channel);
}

// ─ E. Interaction Sub-handlers ───────────────────────────────────────────────

async function handleTrtNightVote(interaction, game, channel) {
    const traitorId = interaction.user.id;
    if (!game.traitorIds.has(traitorId)) {
        await interaction.reply({ content: '❌ You are not a Traitor or this is not the night phase.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    if (game.nightVotes.has(traitorId)) {
        await interaction.update({ content: '✅ You have already voted tonight.', components: [] });
        return;
    }

    const value    = interaction.values[0];
    const colonIdx = value.indexOf(':');
    const action   = value.slice(0, colonIdx);
    const targetId = value.slice(colonIdx + 1);

    game.nightVotes.set(traitorId, { action, targetId });
    await interaction.update({ content: `✅ Your vote is locked in: **${action === 'murder' ? 'Murder' : 'Recruit'}** ${game.players.get(targetId)?.name || '?'}`, components: [] });

    // Auto-resolve if all traitors (who got DMs) have voted
    const dmSuccessful = [...game.traitorIds].filter(tid => !game.dmFailedIds.has(tid));
    const allVoted = dmSuccessful.every(tid => game.nightVotes.has(tid));
    if (allVoted && game.phase === 'night' && !game.recruitPending) {
        await trtResolveNight(game, channel);
    }
}

async function handleTrtBanVote(interaction, game, channel) {
    const voterId   = interaction.user.id;
    const player    = game.players.get(voterId);
    if (!player || !player.alive) {
        await interaction.reply({ content: '❌ You are not an active player.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    if (game.banishmentVotes.has(voterId)) {
        await interaction.reply({ content: '❌ You have already voted.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    const targetId = interaction.values[0];
    if (targetId === voterId) {
        await interaction.reply({ content: '❌ You cannot vote for yourself.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    game.banishmentVotes.set(voterId, targetId);

    // Update embed with new vote count
    try {
        const vMsg = await channel.messages.fetch(game.voteMsgId).catch(() => null);
        if (vMsg) await vMsg.edit({ embeds: [trtBanishmentVoteEmbed(game)], components: trtBanishmentVoteSelectMenu(game) });
    } catch (_) {}

    await interaction.reply({ content: `✅ You voted for **${game.players.get(targetId)?.name || '?'}**.`, ephemeral: true });
    setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);

    // Auto-resolve if all living players voted
    const allVoted = trtLivingPlayers(game).every(([uid]) => game.banishmentVotes.has(uid));
    if (allVoted && game.phase === 'vote') {
        await trtResolveBanishment(game, channel);
    }
}

async function handleTrtRecruitAccept(interaction, game, channel) {
    const userId = interaction.user.id;
    if (!game.recruitPending || game.recruitTarget !== userId) {
        await interaction.reply({ content: '❌ This offer has expired.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    if (game.recruitTimer) { clearTimeout(game.recruitTimer); game.recruitTimer = null; }
    game.recruitPending = false;
    game.recruitTarget  = null;

    const player = game.players.get(userId);
    if (!player) {
        await interaction.reply({ content: '❌ Player not found.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    player.role = 'traitor';
    trtUpdateRoleSets(game);

    const traitorId   = [...game.traitorIds].find(tid => tid !== userId);
    const traitorName = game.players.get(traitorId)?.name || 'your ally';
    game.log.recruitments.push({ round: game.round, recruiterName: traitorName, targetName: player.name, accepted: true });

    // Update the recruit offer message and DM role details
    try {
        const allAllyNames = [...game.traitorIds].filter(t => t !== userId).map(t => game.players.get(t)?.name || '?');
        await interaction.update({ embeds: [{ color: 0x7c0a02, title: '🗡️ Welcome, Traitor', description: TRT_TEXT.DM_NOW_TRAITOR(allAllyNames) }], components: [] });
    } catch (_) {}

    // DM the recruiting traitor
    try {
        if (traitorId) {
            const tUser = await client.users.fetch(traitorId);
            await tUser.send({ embeds: [{ color: 0x22c55e, title: '🤝 Recruit Accepted', description: TRT_TEXT.DM_RECRUIT_ACCEPTED(player.name) }] });
        }
    } catch (_) {}

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Night ${game.round}** *(recruitment complete)*\nPress Resolve Night if ready.`,
        trtHostNightComponents(false),
    );

    const win = await trtCheckWin(game, channel);
    if (!win) await trtStartMorning(game, channel, 'safe');
}

async function handleTrtRecruitDecline(interaction, game, channel) {
    const userId = interaction.user.id;
    if (!game.recruitPending || game.recruitTarget !== userId) {
        await interaction.reply({ content: '❌ This offer has expired.', ephemeral: true });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
        return;
    }
    if (game.recruitTimer) { clearTimeout(game.recruitTimer); game.recruitTimer = null; }
    game.recruitPending = false;
    game.recruitTarget  = null;

    const player      = game.players.get(userId);
    const traitorId   = [...game.traitorIds][0];
    const traitorName = game.players.get(traitorId)?.name || 'a Traitor';

    game.log.recruitments.push({ round: game.round, recruiterName: traitorName, targetName: player?.name || '?', accepted: false });

    // Declining = the Traitor silences them. They are murdered to protect the secret.
    try { await interaction.update({ content: '❌ You have declined the offer. You have been silenced by the Traitors.', components: [] }); } catch (_) {}

    // Kill the declining Faithful
    if (player) {
        player.alive = false;
        game.log.murders.push({ round: game.round, victimName: player.name, victimRole: 'faithful' });
        trtUpdateRoleSets(game);
    }

    // Notify recruiting traitor
    try {
        if (traitorId) {
            const tUser = await client.users.fetch(traitorId);
            await tUser.send({ embeds: [{ color: 0xdc2626, title: '🤫 Recruit Declined — Silenced', description: `**${player?.name || '?'}** refused the offer. They have been silenced and will not be returning.` }] });
        }
    } catch (_) {}

    await trtUpdateHostMsg(game, channel,
        `**Host controls — Night ${game.round}** *(recruit declined — target silenced)*`,
        trtHostNightComponents(false),
    );

    const win = await trtCheckWin(game, channel);
    if (!win) await trtStartMorning(game, channel, 'murder', userId);
}

// ── Escape Room Game Logic ───────────────────────────────────────────────────

// ─ A. Procedural generators ──────────────────────────────────────────────────

function escShuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// Every puzzle yields a single uppercase letter "fragment" toward the final
// Master Puzzle. Derived from the correct answer text, stripping a leading
// article so "An echo" yields E, not A.
function escFragFromAnswer(text) {
    return text.replace(/^(a|an|the)\s+/i, '').trim().charAt(0).toUpperCase();
}

// Lenient match for the Final Door's memory-check answer — strips a leading
// article and accepts either string containing the other ("doubloon" matches
// "a tarnished doubloon"), so players aren't penalized for not quoting verbatim.
function escNormItemAnswer(text) {
    return text.toLowerCase().replace(/^(a|an|the)\s+/i, '').trim();
}

function escGenerateVaultPuzzle() {
    // 3 distinct digits 1-9, deduced from logic clues rather than handed over directly.
    const combo = escShuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 3);
    const sum   = combo[0] + combo[1] + combo[2];

    const pairs = [[0, 1], [0, 2], [1, 2]];
    const [a, b] = pairs[Math.floor(Math.random() * pairs.length)];
    const diffClue = combo[a] > combo[b]
        ? `Dial ${a + 1} is exactly **${combo[a] - combo[b]}** more than Dial ${b + 1}.`
        : `Dial ${b + 1} is exactly **${combo[b] - combo[a]}** more than Dial ${a + 1}.`;

    const maxIdx = combo.indexOf(Math.max(...combo));
    const evenCount = combo.filter(d => d % 2 === 0).length;
    const clues  = escShuffle([
        `The three dials sum to **${sum}**.`,
        diffClue,
        `Dial ${maxIdx + 1} holds the **highest** of the three digits.`,
        `Exactly **${evenCount}** of the three digits ${evenCount === 1 ? 'is' : 'are'} even.`,
    ]);

    return {
        type: 'vault',
        prompt: `🔢 A **vault door** blocks your path, sealed by a 3-digit combination (each dial 1-9, no digit repeats).\n\n*${clues[0]}*\n*${clues[1]}*\n*${clues[2]}*\n*${clues[3]}*\n\nWork it out, set each dial, and press **Open Vault**. A wrong guess will tell you how close you got.`,
        data: { combo, guess: [null, null, null], hintedPositions: [] },
        fragment: String.fromCharCode(65 + (sum % 26)),
    };
}

// Cipher Evolution — instead of always being the same method, each cipher puzzle
// rotates between 3 real cipher families. The coded text is shown with NO table
// and no name — figuring out *which* cipher it even is is the first half of the
// puzzle. The first Hint click reveals the method + lookup table (a safety net,
// never a requirement) so the puzzle stays fair for players who don't recognize
// Morse/Atbash on sight.
const ESC_POLYBIUS_ALPHABET = 'ABCDEFGHIKLMNOPQRSTUVWXYZ'; // 25 letters, J merged into I

function escPolybiusGridText() {
    const lines = ['    1 2 3 4 5'];
    for (let r = 0; r < 5; r++) {
        lines.push(`${r + 1} │ ${ESC_POLYBIUS_ALPHABET.slice(r * 5, r * 5 + 5).split('').join(' ')}`);
    }
    return lines.join('\n');
}

function escPolybiusEncode(word) {
    return word.toUpperCase().replace(/J/g, 'I').split('').map(ch => {
        const idx = ESC_POLYBIUS_ALPHABET.indexOf(ch);
        return `${Math.floor(idx / 5) + 1}${(idx % 5) + 1}`;
    }).join(' ');
}

function escAtbashEncode(word) {
    return word.toUpperCase().split('').map(ch => String.fromCharCode(90 - (ch.charCodeAt(0) - 65))).join('');
}

const ESC_MORSE_MAP = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
    K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
    U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
};

function escMorseEncode(word) {
    return word.toUpperCase().split('').map(ch => ESC_MORSE_MAP[ch]).join(' / ');
}

function escGenerateCipherPuzzle() {
    const word   = ESC_CIPHER_WORDS[Math.floor(Math.random() * ESC_CIPHER_WORDS.length)];
    const method = ['polybius', 'atbash', 'morse'][Math.floor(Math.random() * 3)];

    let coded, methodName, tableText;
    if (method === 'polybius') {
        coded      = escPolybiusEncode(word);
        methodName = 'Polybius square';
        tableText  = escPolybiusGridText();
    } else if (method === 'atbash') {
        coded      = escAtbashEncode(word);
        methodName = 'Atbash cipher — the alphabet reversed';
        tableText  = 'A B C D E F G H I J K L M N O P Q R S T U V W X Y Z\nZ Y X W V U T S R Q P O N M L K J I H G F E D C B A';
    } else {
        coded      = escMorseEncode(word);
        methodName = 'Morse code';
        const used = [...new Set(word.toUpperCase().split(''))].sort();
        tableText  = used.map(l => `${l} = ${ESC_MORSE_MAP[l]}`).join('   ');
    }

    return {
        type: 'cipher',
        prompt: `🔡 A coded message is etched into the wall:\n\n\`\`\`\n${coded}\n\`\`\`\n\nIdentify how it's encoded, decode it, and type the word. (Stuck? **Hint** will reveal the method.)`,
        data: { answer: word, revealedLetters: 0, methodName, tableText, methodRevealed: false },
        fragment: word.charAt(0),
    };
}

// Anagram/wordplay clues — multiple options are genuine anagrams of the same
// letters; the definition is what picks the one correct answer (the real
// cryptic-crossword trick: wordplay narrows it down, definition confirms it).
const ESC_ANAGRAM_CLUES = [
    { letters: 'E L S T I N', def: 'quiet',                                    options: ['SILENT', 'LISTEN', 'ENLIST', 'TINSEL'], correct: 0 },
    { letters: 'A E R S T',   def: 'a weapon that delivers an electric shock', options: ['STARE', 'TEARS', 'RATES', 'TASER'],     correct: 3 },
    { letters: 'E N O S T',   def: 'the beginning of something',               options: ['ONSET', 'STONE', 'TONES', 'NOTES'],     correct: 0 },
    { letters: 'A E M T',     def: 'to make less wild',                        options: ['MEAT', 'TAME', 'TEAM', 'MATE'],         correct: 1 },
    { letters: 'O P S T',     def: 'to come to a halt',                        options: ['STOP', 'POTS', 'SPOT', 'TOPS'],         correct: 0 },
    { letters: 'A E P S T',   def: 'a sudden flood or outpouring',             options: ['PASTE', 'PATES', 'SPATE', 'TAPES'],     correct: 2 },
    { letters: 'A E L P S',   def: 'the sounds made by bells',                 options: ['PLEAS', 'LEAPS', 'PALES', 'PEALS'],     correct: 3 },
];

function escGenerateRiddlePuzzle() {
    let promptText, options, correct;
    if (Math.random() < 0.5) {
        const ana = ESC_ANAGRAM_CLUES[Math.floor(Math.random() * ESC_ANAGRAM_CLUES.length)];
        promptText = `🔤 Unscramble **${ana.letters}** to spell a word meaning *"${ana.def}"*.`;
        options = ana.options;
        correct = ana.correct;
    } else {
        const riddle = ESC_RIDDLES[Math.floor(Math.random() * ESC_RIDDLES.length)];
        promptText = `🧩 A voice echoes through the room:\n\n*"${riddle.q}"*`;
        options = riddle.options;
        correct = riddle.correct;
    }
    const order        = escShuffle([0, 1, 2, 3]);
    const shuffled      = order.map(i => options[i]);
    const correctIndex = order.indexOf(correct);
    return {
        type: 'riddle',
        prompt: promptText,
        data: { options: shuffled, correctIndex, ruledOut: [] },
        fragment: escFragFromAnswer(options[correct]),
    };
}

function escGenerateSequencePuzzle() {
    const symbols = escShuffle(ESC_SEQUENCE_SYMBOLS);
    const values  = escShuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, symbols.length);
    const legend  = symbols.map((s, i) => `${s} = **${values[i]}**`).join('    ');

    const lowestFirst = Math.random() < 0.5;
    const sorted = symbols.map((s, i) => ({ sym: s, val: values[i] })).sort((a, b) => a.val - b.val);
    const chosen = lowestFirst ? sorted.slice(0, 3) : sorted.slice(-3).reverse();
    const sequence = chosen.map(p => p.sym);

    const ruleText = lowestFirst
        ? 'Press the **3 lowest-value** symbols, smallest value first.'
        : 'Press the **3 highest-value** symbols, largest value first.';

    return {
        type: 'sequence',
        prompt: `✨ Five symbols glow on the wall, each humming with a hidden value:\n\n${legend}\n\n${ruleText}`,
        data: { sequence, pressed: [] },
        fragment: String.fromCharCode(65 + (chosen[0].val - 1)),
    };
}

function escGenerateWardPuzzle() {
    const ward = ESC_WARD_SETS[Math.floor(Math.random() * ESC_WARD_SETS.length)];
    return {
        type: 'ward',
        prompt: `🛡️ A warded gate bars the way. ${ward.clue}\n\n**Press the correct symbol below.**`,
        data: { options: ward.options, correctIndex: ward.correct, ruledOut: [] },
        fragment: ward.name.charAt(0),
    };
}

// Black-box function puzzle — 3 input/output pairs from a hidden formula; player
// must infer the rule and predict a 4th output. Infinitely replayable (random
// coefficients), and the modal-only submission fits Discord cleanly.
function escGenerateBlackboxPuzzle() {
    const isQuadratic = Math.random() < 0.5;
    const a = 2 + Math.floor(Math.random() * 4); // 2-5
    const b = 1 + Math.floor(Math.random() * 10); // 1-10
    const f = isQuadratic ? (x => a * x * x + b) : (x => a * x + b);
    const formulaText = isQuadratic ? `${a}x² + ${b}` : `${a}x + ${b}`;
    const kind = isQuadratic ? 'a squared relationship' : 'a straight-line relationship';

    const inputs  = escShuffle([2, 3, 4, 5, 6, 7, 8]).slice(0, 4);
    const samples = inputs.slice(0, 3);
    const target  = inputs[3];
    const answer  = f(target);
    const pairs   = samples.map(x => `INPUT: ${x}   →   OUTPUT: ${f(x)}`).join('\n');

    return {
        type: 'blackbox',
        prompt: `⚙️ A strange machine hums in the corner. Feed it a number, and it returns another:\n\n\`\`\`\n${pairs}\n\`\`\`\n\nWork out the rule, then submit the output for **INPUT: ${target}**.`,
        data: { answer: String(answer), kind, formulaText, hintStage: 0 },
        fragment: String.fromCharCode(65 + (answer % 26)),
    };
}

function escGenerateWitnessPuzzle() {
    const names    = escShuffle(ESC_WITNESS_NAMES).slice(0, 3);
    const template = ESC_WITNESS_TEMPLATES[Math.floor(Math.random() * ESC_WITNESS_TEMPLATES.length)];
    const statements = template.build(names);

    const order        = escShuffle([0, 1, 2]);
    const options      = order.map(i => names[i]);
    const correctIndex = order.indexOf(template.answerIndex);

    return {
        type: 'witness',
        prompt: `🕵️ Three witnesses are questioned. ${template.rule}\n\n${statements.join('\n')}\n\n**${template.question}**`,
        data: { options, correctIndex, ruledOut: [] },
        fragment: names[template.answerIndex].charAt(0).toUpperCase(),
    };
}

// Asymmetric split-clue puzzle (co-op only) — the code is split between two random
// players via two separate DMs. Neither half alone is enough; the puzzle is only
// solvable if the group actually talks to each other and combines what they know.
function escGenerateSplitPuzzle(game) {
    const playerIds   = [...game.players.keys()];
    const [aId, bId]  = escShuffle(playerIds).slice(0, 2);
    const code        = String(1000 + Math.floor(Math.random() * 9000));
    return {
        type: 'split',
        prompt: `🔐 A reinforced gate demands a 4-digit code. Its mechanism has split the code between two minds in your group — check your DMs, and pool what you know.`,
        data: { code, half1: code.slice(0, 2), half2: code.slice(2, 4), playerAId: aId, playerBId: bId, dmsSent: false },
        fragment: String.fromCharCode(65 + parseInt(code[0], 10)),
    };
}

const ESC_GENERATORS = {
    vault:    escGenerateVaultPuzzle,
    cipher:   escGenerateCipherPuzzle,
    riddle:   escGenerateRiddlePuzzle,
    sequence: escGenerateSequencePuzzle,
    ward:     escGenerateWardPuzzle,
    blackbox: escGenerateBlackboxPuzzle,
    witness:  escGenerateWitnessPuzzle,
    split:    escGenerateSplitPuzzle,
};

function escGenerateRun(theme, mode, game, presetTypes) {
    const pool  = mode === 'coop' ? ESC_PUZZLE_TYPES_COOP : ESC_PUZZLE_TYPES;
    const types = presetTypes || escShuffle(pool).slice(0, ESC_ROOM_COUNT);
    return types.map((type, i) => ({
        roomNumber: i + 1,
        item: theme.loot[i % theme.loot.length],
        puzzle: ESC_GENERATORS[type](game),
        solved: false,
    }));
}

function escNewProgress(theme, mode, game, presetTypes) {
    return {
        theme,
        rooms: escGenerateRun(theme, mode, game, presetTypes),
        currentRoomIndex: 0,
        inventory: [],
        fragments: [],
        finalPuzzle: null,
        hintsUsed: 0,
        finished: false,
        finishedAt: null,
        startedAt: null,
        msgId: null,
    };
}

function escCurrentRoom(progress) {
    return progress.rooms[progress.currentRoomIndex] || null;
}

function escAtFinalPuzzle(progress) {
    return progress.currentRoomIndex >= progress.rooms.length && !!progress.finalPuzzle && !progress.finalPuzzle.solved;
}

// The 4 fragments combine into the Master Puzzle's answer. The order rule is
// picked once per run and stated explicitly — no guessing required, just
// correctly recalling what you collected and applying the stated rule.
function escMakeFinalPuzzle(progress) {
    const orderKind = ['forward', 'reverse', 'alpha'][Math.floor(Math.random() * 3)];
    let ordered;
    if (orderKind === 'forward') ordered = [...progress.fragments];
    else if (orderKind === 'reverse') ordered = [...progress.fragments].reverse();
    else ordered = [...progress.fragments].sort();
    const orderText = orderKind === 'forward'
        ? 'in the order you found them'
        : orderKind === 'reverse'
            ? 'in REVERSE order of discovery'
            : 'sorted alphabetically';

    // The inventory isn't just flavor — recalling one item is part of getting out.
    const memoryRoomIdx = Math.floor(Math.random() * progress.rooms.length);
    const memoryItem    = progress.rooms[memoryRoomIdx].item;
    const memoryType    = progress.rooms[memoryRoomIdx].puzzle.type;

    return { orderKind, orderText, answer: ordered.join(''), memoryRoomIdx, memoryItem, memoryType, solved: false };
}

// ─ B. Rendering ───────────────────────────────────────────────────────────────

function escProgressEmbed(progress, opts = {}) {
    const room  = escCurrentRoom(progress);
    const theme = progress.theme;
    const inv   = progress.inventory.length ? progress.inventory.map(i => `▸ ${i}`).join('\n') : '*Empty*';
    const frags = progress.fragments.length ? progress.fragments.join(' · ') : '*None yet*';
    return {
        color: theme.color,
        title: `${theme.emoji}  ${theme.name}  —  Room ${room ? room.roomNumber : ESC_ROOM_COUNT} / ${ESC_ROOM_COUNT}`,
        description: room ? room.puzzle.prompt : '*The room is clear.*',
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: '🎒  Inventory', value: inv },
            { name: '🔤  Fragments (for the final door)', value: frags },
        ],
        footer: { text: opts.footer || '💡 Use the Hint button if you\'re stuck' },
    };
}

function escFinishedEmbed(progress) {
    const theme   = progress.theme;
    const elapsed = progress.finishedAt - progress.startedAt;
    const mins    = Math.floor(elapsed / 60000);
    const secs    = Math.floor((elapsed % 60000) / 1000);
    return {
        color: 0x22c55e,
        title: `${theme.emoji}  YOU ESCAPED!`,
        description: `You broke free from **${theme.name}** in **${mins}m ${secs}s** (${progress.hintsUsed} hint${progress.hintsUsed === 1 ? '' : 's'} used) by cracking the final code **${progress.finalPuzzle.answer}**, collecting:\n\n${progress.inventory.map(i => `▸ ${i}`).join('\n') || '*nothing*'}`,
    };
}

function escFinalPuzzleEmbed(progress) {
    const theme = progress.theme;
    return {
        color: theme.color,
        title: `${theme.emoji}  ${theme.name}  —  THE FINAL DOOR`,
        description: `All four rooms are cleared. A final door blocks the way out, fitted with a 4-character lock — and a second mechanism that only opens for someone who was paying attention.\n\nYou collected these fragments, in order: **${progress.fragments.join(' · ')}**\n\nThe door wants them **${progress.finalPuzzle.orderText}**. It also demands: **what did you find in the ${progress.finalPuzzle.memoryType} room?**\n\nPress the button below and answer both.`,
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: '🎒  Inventory', value: progress.inventory.map(i => `▸ ${i}`).join('\n') || '*Empty*' },
        ],
        footer: { text: '💡 Use the Hint button if you forget either answer' },
    };
}

function escFinalPuzzleComponents() {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('esc:final:open').setLabel('Open the Final Door').setStyle(ButtonStyle.Success).setEmoji('🚪'),
        new ButtonBuilder().setCustomId('esc:final:hint').setLabel('Hint').setStyle(ButtonStyle.Secondary).setEmoji('💡'),
    )];
}

function escPuzzleComponents(progress) {
    const room = escCurrentRoom(progress);
    if (!room) return [];
    const puzzle = room.puzzle;
    const rows = [];
    const hintBtn = new ButtonBuilder().setCustomId('esc:hint').setLabel('Hint').setStyle(ButtonStyle.Secondary).setEmoji('💡');

    if (puzzle.type === 'vault') {
        for (let i = 0; i < 3; i++) {
            const menu = new StringSelectMenuBuilder()
                .setCustomId(`esc:vault:dial:${i}`)
                .setPlaceholder(`Dial ${i + 1}: ${puzzle.data.guess[i] ?? '?'}`)
                .addOptions(Array.from({ length: 9 }, (_, n) => ({ label: String(n + 1), value: String(n + 1) })));
            rows.push(new ActionRowBuilder().addComponents(menu));
        }
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('esc:vault:submit').setLabel('Open Vault').setStyle(ButtonStyle.Success).setEmoji('🔓'),
            hintBtn,
        ));
    } else if (puzzle.type === 'cipher') {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('esc:cipher:open').setLabel('Decode').setStyle(ButtonStyle.Primary).setEmoji('🔡'),
            hintBtn,
        ));
    } else if (puzzle.type === 'riddle') {
        const ruledOut = puzzle.data.ruledOut || [];
        const optBtns = puzzle.data.options.map((opt, idx) => {
            const isOut = ruledOut.includes(idx);
            return new ButtonBuilder()
                .setCustomId(`esc:riddle:${idx}`)
                .setLabel(`${isOut ? '❌ ' : ''}${String.fromCharCode(65 + idx)}. ${opt}`.slice(0, 80))
                .setStyle(isOut ? ButtonStyle.Danger : ButtonStyle.Secondary)
                .setDisabled(isOut);
        });
        rows.push(new ActionRowBuilder().addComponents(optBtns));
        rows.push(new ActionRowBuilder().addComponents(hintBtn));
    } else if (puzzle.type === 'sequence') {
        const btns = ESC_SEQUENCE_SYMBOLS.map(sym => new ButtonBuilder().setCustomId(`esc:sequence:${sym}`).setLabel(sym).setStyle(ButtonStyle.Secondary));
        rows.push(new ActionRowBuilder().addComponents(btns));
        rows.push(new ActionRowBuilder().addComponents(hintBtn));
    } else if (puzzle.type === 'ward') {
        const ruledOut = puzzle.data.ruledOut || [];
        const optBtns = puzzle.data.options.map((opt, idx) => {
            const isOut = ruledOut.includes(idx);
            return new ButtonBuilder()
                .setCustomId(`esc:ward:${idx}`)
                .setEmoji(opt)
                .setStyle(isOut ? ButtonStyle.Danger : ButtonStyle.Secondary)
                .setDisabled(isOut);
        });
        rows.push(new ActionRowBuilder().addComponents(optBtns));
        rows.push(new ActionRowBuilder().addComponents(hintBtn));
    } else if (puzzle.type === 'blackbox') {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('esc:blackbox:open').setLabel('Submit Output').setStyle(ButtonStyle.Primary).setEmoji('⚙️'),
            hintBtn,
        ));
    } else if (puzzle.type === 'witness') {
        const ruledOut = puzzle.data.ruledOut || [];
        const optBtns = puzzle.data.options.map((name, idx) => {
            const isOut = ruledOut.includes(idx);
            return new ButtonBuilder()
                .setCustomId(`esc:witness:${idx}`)
                .setLabel(`${isOut ? '❌ ' : ''}${name}`)
                .setStyle(isOut ? ButtonStyle.Danger : ButtonStyle.Secondary)
                .setDisabled(isOut);
        });
        rows.push(new ActionRowBuilder().addComponents(optBtns));
        rows.push(new ActionRowBuilder().addComponents(hintBtn));
    } else if (puzzle.type === 'split') {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('esc:split:open').setLabel('Submit Code').setStyle(ButtonStyle.Primary).setEmoji('🔐'),
            hintBtn,
        ));
    }
    return rows;
}

function escLobbyEmbed(game) {
    const playerList = [...game.players.values()].map(p => `▸ ${p.name}`).join('\n') || '*No players yet — be the first!*';
    const modeText = game.mode === 'race'
        ? '🏁 **Race** — everyone gets their own room and races to escape first'
        : '🤝 **Co-op** — everyone shares one room and escapes together';
    return {
        color: 0x16213e,
        title: '🔒  ESCAPE ROOM  —  LOBBY',
        description: [
            'A procedurally generated escape room — every game is different.',
            'Crack vaults, decode ciphers, answer riddles, repeat symbol sequences, and find the right ward to pass.',
            '',
            modeText,
        ].join('\n'),
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: `👥  Players  (${game.players.size} / ${ESC_MAX_PLAYERS})`, value: playerList },
            { name: '​', value: `Host can toggle mode below • Time limit once started: ${ESC_TIME_LIMIT_MS / 60000} min` },
        ],
        footer: { text: '⏱  Lobby closes in 15 minutes' },
    };
}

function escLobbyComponents() {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('esc:join').setLabel('Join').setStyle(ButtonStyle.Primary).setEmoji('🙋'),
        new ButtonBuilder().setCustomId('esc:leave').setLabel('Leave').setStyle(ButtonStyle.Secondary).setEmoji('🚪'),
        new ButtonBuilder().setCustomId('esc:opt:mode').setLabel('Toggle Mode').setStyle(ButtonStyle.Secondary).setEmoji('🔁'),
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('esc:start').setLabel('Start Game').setStyle(ButtonStyle.Success).setEmoji('▶️'),
        new ButtonBuilder().setCustomId('esc:end').setLabel('Cancel').setStyle(ButtonStyle.Danger).setEmoji('✖️'),
    );
    return [row1, row2];
}

function escHostComponents(game) {
    const btns = [];
    if (game.mode === 'coop') btns.push(new ButtonBuilder().setCustomId('esc:hostskip').setLabel('Skip Room').setStyle(ButtonStyle.Secondary).setEmoji('⏭️'));
    btns.push(new ButtonBuilder().setCustomId('esc:end').setLabel('End Game').setStyle(ButtonStyle.Danger).setEmoji('✖️'));
    return [new ActionRowBuilder().addComponents(btns)];
}

function escLeaderboardEmbed(game) {
    const remaining = Math.max(0, game.deadlineTs - Date.now());
    const mins = Math.floor(remaining / 60000);
    const rows = [...game.players.values()]
        .map(p => ({ name: p.name, progress: p.progress }))
        .sort((a, b) => {
            if (a.progress.finished && b.progress.finished) return a.progress.finishedAt - b.progress.finishedAt;
            if (a.progress.finished) return -1;
            if (b.progress.finished) return 1;
            return b.progress.currentRoomIndex - a.progress.currentRoomIndex;
        })
        .map((r, i) => {
            if (r.progress.finished) {
                const elapsed = r.progress.finishedAt - r.progress.startedAt;
                return `🏆 **${i + 1}.** ${r.name} — escaped in ${Math.floor(elapsed / 60000)}m ${Math.floor((elapsed % 60000) / 1000)}s`;
            }
            if (escAtFinalPuzzle(r.progress)) return `▸ ${r.name} — at the **Final Door**`;
            return `▸ ${r.name} — Room ${r.progress.currentRoomIndex + 1} / ${ESC_ROOM_COUNT}`;
        })
        .join('\n');
    return {
        color: 0x16213e,
        title: '🏁  ESCAPE ROOM — RACE',
        description: `Check your **DMs** for your own room! First to escape wins.\n\n⏳ Time remaining: **${mins} min**`,
        fields: [
            { name: '​', value: '─────────────────────────────' },
            { name: '📊  Standings', value: rows || '*No players*' },
        ],
    };
}

// ─ C. Helpers ────────────────────────────────────────────────────────────────

function escIsHost(interaction, game) {
    return interaction.user.id === game.hostId ||
           interaction.user.id === OWNER_DISCORD_ID ||
           interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
}

function escCleanup(game) {
    if (!game) return;
    if (game.lobbyTimer) clearTimeout(game.lobbyTimer);
    if (game.deadlineTimer) clearTimeout(game.deadlineTimer);
    for (const t of game.warningTimers || []) clearTimeout(t);
    for (const uid of game.players.keys()) escapePlayerMap.delete(uid);
    escapeGames.delete(game.channelId);
}

function escGetContext(interaction) {
    const channelId = escapePlayerMap.get(interaction.user.id);
    const game = channelId ? escapeGames.get(channelId) : null;
    if (!game || game.phase !== 'playing') return null;
    const player = game.players.get(interaction.user.id);
    if (!player) return null;
    const progress = game.mode === 'race' ? player.progress : game.progress;
    if (!progress || progress.finished) return null;
    return { game, player, progress, userIdForDm: game.mode === 'race' ? interaction.user.id : null };
}

// ─ D. Flow control ───────────────────────────────────────────────────────────

// DMs the two halves of a 'split' room's code to its assigned players, the moment
// that room becomes the current one (not at generation time) — keeps room order
// from being spoiled and matches how every other puzzle is only shown when reached.
async function escAnnounceSplitIfNeeded(progress) {
    const room = escCurrentRoom(progress);
    if (!room || room.puzzle.type !== 'split' || room.puzzle.data.dmsSent) return;
    const { half1, half2, playerAId, playerBId } = room.puzzle.data;
    room.puzzle.data.dmsSent = true; // set first — a slow/failed DM must not cause a duplicate send on re-render
    try {
        const userA = await client.users.fetch(playerAId);
        await userA.send({ content: `🔐 **Gate code — Half A:** the first two digits are **${half1}**. Find out who has the other half!` });
    } catch (_) {}
    try {
        const userB = await client.users.fetch(playerBId);
        await userB.send({ content: `🔐 **Gate code — Half B:** the last two digits are **${half2}**. Find out who has the other half!` });
    } catch (_) {}
}

async function escStartGame(game, channel) {
    game.phase      = 'playing';
    game.startedAt  = Date.now();
    game.deadlineTs = game.startedAt + ESC_TIME_LIMIT_MS;
    const theme = ESC_THEMES[Math.floor(Math.random() * ESC_THEMES.length)];

    if (game.mode === 'coop') {
        game.progress = escNewProgress(theme, 'coop', game);
        game.progress.startedAt = game.startedAt;
        await channel.send({ embeds: [{ color: theme.color, title: `${theme.emoji}  ${theme.name}`, description: theme.intro }] }).catch(() => {});
        const msg = await channel.send({ embeds: [escProgressEmbed(game.progress)], components: escPuzzleComponents(game.progress) });
        game.progress.msgId = msg.id;
        await escAnnounceSplitIfNeeded(game.progress);
        const hostMsg = await channel.send({ content: '**Host controls:**', components: escHostComponents(game) }).catch(() => null);
        if (hostMsg) game.hostMsgId = hostMsg.id;
    } else {
        // Same 4 puzzle TYPES for every racer, each with independently randomized
        // content (different vault digits, cipher word, etc.) — keeps the race fair
        // (no one gets handed an easier genre than someone else in the same round)
        // while each player's specific instance is still their own.
        const raceTypes = escShuffle(ESC_PUZZLE_TYPES).slice(0, ESC_ROOM_COUNT);
        const dmFailed = [];
        for (const [uid, p] of game.players) {
            p.progress = escNewProgress(theme, 'race', game, raceTypes);
            p.progress.startedAt = game.startedAt;
            try {
                const user = await client.users.fetch(uid);
                await user.send({ embeds: [{ color: theme.color, title: `${theme.emoji}  ${theme.name}`, description: theme.intro }] });
                const msg = await user.send({ embeds: [escProgressEmbed(p.progress)], components: escPuzzleComponents(p.progress) });
                p.progress.msgId = msg.id;
            } catch (_) {
                dmFailed.push(uid);
            }
        }
        for (const uid of dmFailed) {
            game.players.delete(uid);
            escapePlayerMap.delete(uid);
        }
        if (dmFailed.length > 0) await channel.send({ content: `⚠️ Could not DM ${dmFailed.length} player(s) — they were removed from the race.` }).catch(() => {});
        if (game.players.size === 0) { await escEndGame(game, channel, null); return; }

        const lbMsg = await channel.send({ embeds: [escLeaderboardEmbed(game)], components: escHostComponents(game) });
        game.leaderboardMsgId = lbMsg.id;
        game.hostMsgId        = lbMsg.id;
    }

    game.warningTimers = [];
    [10, 5, 2].forEach(mins => {
        const delay = ESC_TIME_LIMIT_MS - mins * 60 * 1000;
        if (delay > 0) {
            game.warningTimers.push(setTimeout(async () => {
                if (escapeGames.get(game.channelId) === game && game.phase === 'playing') {
                    await channel.send({ content: `⏳ **${mins} minute${mins === 1 ? '' : 's'} remaining!**` }).catch(() => {});
                }
            }, delay));
        }
    });
    game.deadlineTimer = setTimeout(async () => {
        if (escapeGames.get(game.channelId) === game && game.phase === 'playing') {
            await escEndGame(game, channel, null, 'timeout');
        }
    }, ESC_TIME_LIMIT_MS);
}

async function escFinishCoop(game, channel) {
    const progress = game.progress;
    const elapsed  = progress.finishedAt - progress.startedAt;
    const embed = {
        color: 0x22c55e,
        title: '🎉  THE TEAM ESCAPED!',
        description: `Everyone broke free from **${progress.theme.name}** in **${Math.floor(elapsed / 60000)}m ${Math.floor((elapsed % 60000) / 1000)}s** (${progress.hintsUsed} hint${progress.hintsUsed === 1 ? '' : 's'} used) by cracking the final code **${progress.finalPuzzle.answer}**!\n\n**Collected:**\n${progress.inventory.map(i => `▸ ${i}`).join('\n') || '*nothing*'}`,
        footer: { text: 'Run /escaperoom start to play again!' },
    };
    await channel.send({ embeds: [embed] }).catch(() => {});
    escCleanup(game);
}

async function escFinishRacePlayer(game, player, progress) {
    const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
    if (channel && game.leaderboardMsgId) {
        const msg = await channel.messages.fetch(game.leaderboardMsgId).catch(() => null);
        if (msg) await msg.edit({ embeds: [escLeaderboardEmbed(game)], components: escHostComponents(game) }).catch(() => {});
    }
    const allFinished = [...game.players.values()].every(p => p.progress?.finished);
    if (allFinished && channel) await escEndGame(game, channel, null, 'allfinished');
}

async function escEndGame(game, channel, byName, reason) {
    game.phase = 'ended';
    let embed;
    if (reason === 'timeout') {
        embed = { color: 0xdc2626, title: '⏰  TIME\'S UP — TRAPPED!', description: game.mode === 'coop' ? 'The team ran out of time and remains trapped.' : 'Time ran out — final standings below.', footer: { text: 'Run /escaperoom start to play again!' } };
    } else if (reason === 'allfinished') {
        embed = { color: 0x22c55e, title: '🏁  RACE COMPLETE!', description: 'Everyone has escaped! Final standings below.', footer: { text: 'Run /escaperoom start to play again!' } };
    } else {
        embed = { color: 0x6b7280, title: '🚫  GAME ENDED', description: byName ? `Game ended by **${byName}**.` : 'Game cancelled — lobby timed out.', footer: { text: 'Run /escaperoom start to play again!' } };
    }

    if (game.mode === 'race' && (reason === 'timeout' || reason === 'allfinished') && game.players.size > 0) {
        await channel.send({ embeds: [embed, escLeaderboardEmbed(game)] }).catch(() => {});
    } else {
        await channel.send({ embeds: [embed] }).catch(() => {});
    }
    if (game.hostMsgId) {
        try { const m = await channel.messages.fetch(game.hostMsgId).catch(() => null); if (m) await m.edit({ components: [] }); } catch (_) {}
    }
    if (game.lobbyMsgId && game.phase === 'ended' && game.lobbyMsgId !== game.hostMsgId) {
        try { const m = await channel.messages.fetch(game.lobbyMsgId).catch(() => null); if (m) await m.edit({ components: [] }); } catch (_) {}
    }
    escCleanup(game);
}

async function escSolveAndAdvance(interaction, ctx) {
    const { progress } = ctx;
    const room = escCurrentRoom(progress);
    progress.inventory.push(room.item);
    progress.fragments.push(room.puzzle.fragment);
    progress.currentRoomIndex++;

    if (progress.currentRoomIndex >= progress.rooms.length && !progress.finalPuzzle) {
        progress.finalPuzzle = escMakeFinalPuzzle(progress);
    }

    const atFinal     = escAtFinalPuzzle(progress);
    const embed       = atFinal ? escFinalPuzzleEmbed(progress) : escProgressEmbed(progress, { footer: `✅ Found: ${room.item}! Fragment collected: ${room.puzzle.fragment}` });
    const components  = atFinal ? escFinalPuzzleComponents() : escPuzzleComponents(progress);
    await interaction.update({ embeds: [embed], components });

    if (!atFinal) await escAnnounceSplitIfNeeded(progress);
}

// Called once the Master Puzzle's modal is solved — this is the actual "escaped" moment.
async function escFinishFinalPuzzle(ctx) {
    const { game, player, progress } = ctx;
    progress.finished   = true;
    progress.finishedAt = Date.now();
    if (game.mode === 'coop') {
        const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
        if (channel) await escFinishCoop(game, channel);
    } else {
        await escFinishRacePlayer(game, player, progress);
    }
}

// ─ E. Hints ───────────────────────────────────────────────────────────────

// Hints never hand over the solution outright — they cost a click and only
// narrow things down (reveal one digit/letter/symbol, or rule out one wrong option).
async function escGiveHint(interaction, room, progress) {
    const puzzle = room.puzzle;

    if (puzzle.type === 'vault') {
        const { combo, hintedPositions } = puzzle.data;
        const remaining = [0, 1, 2].filter(i => !hintedPositions.includes(i));
        if (remaining.length === 0) {
            await interaction.reply({ content: '💡 Every dial has already been revealed via hints — combine them and submit!', ephemeral: true });
            return;
        }
        const pos = remaining[Math.floor(Math.random() * remaining.length)];
        hintedPositions.push(pos);
        progress.hintsUsed++;
        await interaction.reply({ content: `💡 Dial ${pos + 1} is **${combo[pos]}**. (${remaining.length - 1} dial${remaining.length - 1 === 1 ? '' : 's'} still unrevealed.)`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'cipher') {
        const { answer } = puzzle.data;
        if (!puzzle.data.methodRevealed) {
            puzzle.data.methodRevealed = true;
            progress.hintsUsed++;
            await interaction.reply({ content: `💡 This is a **${puzzle.data.methodName}**.\n\`\`\`\n${puzzle.data.tableText}\n\`\`\``, ephemeral: true });
            return;
        }
        if (puzzle.data.revealedLetters >= answer.length) {
            await interaction.reply({ content: '💡 The whole word is already revealed — type it in!', ephemeral: true });
            return;
        }
        puzzle.data.revealedLetters++;
        progress.hintsUsed++;
        const shown = answer.split('').map((ch, i) => i < puzzle.data.revealedLetters ? ch : '_').join(' ');
        await interaction.reply({ content: `💡 ${shown}`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'riddle') {
        const { options, correctIndex, ruledOut } = puzzle.data;
        const candidates = options.map((_, i) => i).filter(i => i !== correctIndex && !ruledOut.includes(i));
        if (candidates.length === 0) {
            await interaction.reply({ content: '💡 No more options left to rule out — you\'ve narrowed it down as far as hints can take you!', ephemeral: true });
            return;
        }
        const idx = candidates[Math.floor(Math.random() * candidates.length)];
        ruledOut.push(idx);
        progress.hintsUsed++;
        await interaction.update({ embeds: [escProgressEmbed(progress)], components: escPuzzleComponents(progress) });
        await interaction.followUp({ content: `💡 It's **not** "${options[idx]}".`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'sequence') {
        const { sequence, pressed } = puzzle.data;
        if (pressed.length >= sequence.length) {
            await interaction.reply({ content: '💡 You\'re already on the last symbol!', ephemeral: true });
            return;
        }
        progress.hintsUsed++;
        await interaction.reply({ content: `💡 The next symbol to press is ${sequence[pressed.length]}.`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'ward') {
        const { options, correctIndex, ruledOut } = puzzle.data;
        const candidates = options.map((_, i) => i).filter(i => i !== correctIndex && !ruledOut.includes(i));
        if (candidates.length === 0) {
            await interaction.reply({ content: '💡 No more symbols left to rule out — you\'ve narrowed it down as far as hints can take you!', ephemeral: true });
            return;
        }
        const idx = candidates[Math.floor(Math.random() * candidates.length)];
        ruledOut.push(idx);
        progress.hintsUsed++;
        await interaction.update({ embeds: [escProgressEmbed(progress)], components: escPuzzleComponents(progress) });
        await interaction.followUp({ content: `💡 It's **not** ${options[idx]}.`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'blackbox') {
        if (puzzle.data.hintStage === 0) {
            puzzle.data.hintStage = 1;
            progress.hintsUsed++;
            await interaction.reply({ content: `💡 The machine follows **${puzzle.data.kind}** — plot how the output changes as the input grows.`, ephemeral: true });
            return;
        }
        if (puzzle.data.hintStage === 1) {
            puzzle.data.hintStage = 2;
            progress.hintsUsed++;
            await interaction.reply({ content: `💡 The formula is **f(x) = ${puzzle.data.formulaText}**. Now compute it for the target input yourself.`, ephemeral: true });
            return;
        }
        await interaction.reply({ content: '💡 You already have the formula — plug in the target number!', ephemeral: true });
        return;
    }

    if (puzzle.type === 'witness') {
        const { options, correctIndex, ruledOut } = puzzle.data;
        const candidates = options.map((_, i) => i).filter(i => i !== correctIndex && !ruledOut.includes(i));
        if (candidates.length === 0) {
            await interaction.reply({ content: '💡 No more witnesses left to rule out — you\'ve narrowed it down as far as hints can take you!', ephemeral: true });
            return;
        }
        const idx = candidates[Math.floor(Math.random() * candidates.length)];
        ruledOut.push(idx);
        progress.hintsUsed++;
        await interaction.update({ embeds: [escProgressEmbed(progress)], components: escPuzzleComponents(progress) });
        await interaction.followUp({ content: `💡 It's **not** ${options[idx]}. Re-check who that implicates given the rule.`, ephemeral: true });
        return;
    }

    if (puzzle.type === 'split') {
        progress.hintsUsed++;
        await interaction.reply({ content: '💡 This gate\'s code was split between two players in your group via DM. Find out who has each half and combine them — no single person can solve this alone.', ephemeral: true });
        return;
    }
}

// ─ F. Button / select / modal sub-handlers ───────────────────────────────────

async function handleEscButton(interaction) {
    const id = interaction.customId;

    if (id === 'esc:join') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await interaction.reply({ content: '❌ No open lobby.', ephemeral: true }); return; }
        if (game.players.has(interaction.user.id)) { await interaction.reply({ content: '✅ You are already in!', ephemeral: true }); return; }
        if (game.players.size >= ESC_MAX_PLAYERS) { await interaction.reply({ content: '❌ Lobby is full.', ephemeral: true }); return; }
        game.players.set(interaction.user.id, { name: interaction.member?.displayName || interaction.user.username, progress: null });
        escapePlayerMap.set(interaction.user.id, ESCAPE_CHANNEL_ID);
        await interaction.update({ embeds: [escLobbyEmbed(game)], components: escLobbyComponents() });
        return;
    }

    if (id === 'esc:leave') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await interaction.reply({ content: '❌ No open lobby.', ephemeral: true }); return; }
        if (!game.players.has(interaction.user.id)) { await interaction.reply({ content: '❌ You are not in the lobby.', ephemeral: true }); return; }
        if (interaction.user.id === game.hostId) { await interaction.reply({ content: '❌ The host cannot leave — use Cancel instead.', ephemeral: true }); return; }
        game.players.delete(interaction.user.id);
        escapePlayerMap.delete(interaction.user.id);
        await interaction.update({ embeds: [escLobbyEmbed(game)], components: escLobbyComponents() });
        return;
    }

    if (id === 'esc:opt:mode') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await interaction.reply({ content: '❌ No open lobby.', ephemeral: true }); return; }
        if (!escIsHost(interaction, game)) { await interaction.reply({ content: '❌ Only the host can change the mode.', ephemeral: true }); return; }
        game.mode = game.mode === 'coop' ? 'race' : 'coop';
        await interaction.update({ embeds: [escLobbyEmbed(game)], components: escLobbyComponents() });
        return;
    }

    if (id === 'esc:start') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await interaction.reply({ content: '❌ No open lobby.', ephemeral: true }); return; }
        if (!escIsHost(interaction, game)) { await interaction.reply({ content: '❌ Only the host can start the game.', ephemeral: true }); return; }
        const minNeeded = game.mode === 'coop' ? 2 : 1;
        if (game.players.size < minNeeded) { await interaction.reply({ content: `❌ Need at least ${minNeeded} player${minNeeded === 1 ? '' : 's'} for ${game.mode === 'coop' ? 'Co-op' : 'Race'} mode.`, ephemeral: true }); return; }
        await interaction.update({ embeds: interaction.message.embeds, components: [] });
        const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
        if (channel) await escStartGame(game, channel);
        return;
    }

    if (id === 'esc:end') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase === 'ended') { await interaction.reply({ content: '❌ No active game.', ephemeral: true }); return; }
        if (!escIsHost(interaction, game)) { await interaction.reply({ content: '❌ Only the host or a moderator can end the game.', ephemeral: true }); return; }
        await interaction.deferUpdate();
        const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
        if (channel) await escEndGame(game, channel, interaction.member?.displayName || interaction.user.username);
        return;
    }

    if (id === 'esc:hostskip') {
        const game = escapeGames.get(ESCAPE_CHANNEL_ID);
        if (!game || game.phase !== 'playing' || game.mode !== 'coop') { await interaction.reply({ content: '❌ Not available right now.', ephemeral: true }); return; }
        if (!escIsHost(interaction, game)) { await interaction.reply({ content: '❌ Only the host can skip a room.', ephemeral: true }); return; }
        const progress = game.progress;
        if (progress.finished) { await interaction.reply({ content: '❌ The team has already escaped.', ephemeral: true }); return; }
        const skippedRoom = escCurrentRoom(progress);
        progress.fragments.push(skippedRoom.puzzle.fragment);
        progress.currentRoomIndex++;
        if (progress.currentRoomIndex >= progress.rooms.length && !progress.finalPuzzle) {
            progress.finalPuzzle = escMakeFinalPuzzle(progress);
        }
        const atFinal     = escAtFinalPuzzle(progress);
        const embed       = atFinal ? escFinalPuzzleEmbed(progress) : escProgressEmbed(progress, { footer: '⏭️ Host skipped this room.' });
        const components  = atFinal ? escFinalPuzzleComponents() : escPuzzleComponents(progress);
        await interaction.update({ embeds: [embed], components });
        if (!atFinal) await escAnnounceSplitIfNeeded(progress);
        return;
    }

    // ── In-game puzzle actions ────────────────────────────────────────────
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const { progress } = ctx;

    // ── Final Master Puzzle (no `room` — all 4 rooms are already cleared) ──
    if (id === 'esc:final:open') {
        if (!escAtFinalPuzzle(progress)) { await interaction.reply({ content: '❌ No active final puzzle.', ephemeral: true }); return; }
        const modal = new ModalBuilder().setCustomId('esc:final_modal').setTitle('🚪 The Final Door');
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('esc_final_answer').setLabel('Enter the code').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('esc_final_item').setLabel(`What did you find in the ${progress.finalPuzzle.memoryType} room?`).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60),
            ),
        );
        await interaction.showModal(modal);
        return;
    }

    if (id === 'esc:final:hint') {
        if (!escAtFinalPuzzle(progress)) { await interaction.reply({ content: '❌ No active final puzzle.', ephemeral: true }); return; }
        progress.hintsUsed++;
        await interaction.reply({ content: `💡 You collected: **${progress.fragments.join(' · ')}**. The door wants them **${progress.finalPuzzle.orderText}**.\nIn the **${progress.finalPuzzle.memoryType}** room, you found: **${progress.finalPuzzle.memoryItem}**.`, ephemeral: true });
        return;
    }

    const room = escCurrentRoom(progress);
    if (!room) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }

    if (id === 'esc:hint') {
        await escGiveHint(interaction, room, progress);
        return;
    }

    if (id === 'esc:vault:submit') {
        const { combo, guess } = room.puzzle.data;
        if (guess.some(g => g === null)) { await interaction.reply({ content: '❌ Set all 3 dials first.', ephemeral: true }); return; }
        if (guess[0] === combo[0] && guess[1] === combo[1] && guess[2] === combo[2]) {
            await escSolveAndAdvance(interaction, ctx);
        } else {
            // Mastermind-style feedback: how many digits are right, and right-but-wrong-position
            let exact = 0;
            const comboLeft = [...combo];
            const guessLeft = [...guess];
            for (let i = 0; i < 3; i++) {
                if (guessLeft[i] === comboLeft[i]) { exact++; comboLeft[i] = null; guessLeft[i] = null; }
            }
            let present = 0;
            for (let i = 0; i < 3; i++) {
                if (guessLeft[i] === null) continue;
                const idx = comboLeft.indexOf(guessLeft[i]);
                if (idx !== -1) { present++; comboLeft[idx] = null; }
            }
            await interaction.reply({ content: `❌ The vault stays shut.\n**${exact}** dial${exact === 1 ? '' : 's'} correct digit & position, **${present}** correct digit but wrong dial.`, ephemeral: true });
        }
        return;
    }

    if (id === 'esc:cipher:open') {
        const modal = new ModalBuilder().setCustomId('esc:cipher_modal').setTitle('🔡 Decode the Message');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('esc_cipher_answer').setLabel('Decoded word').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(30),
        ));
        await interaction.showModal(modal);
        return;
    }

    if (id.startsWith('esc:riddle:')) {
        const idx = parseInt(id.split(':')[2], 10);
        if (idx === room.puzzle.data.correctIndex) {
            await escSolveAndAdvance(interaction, ctx);
        } else {
            await interaction.reply({ content: '❌ Not quite. Try again.', ephemeral: true });
        }
        return;
    }

    if (id.startsWith('esc:ward:')) {
        const idx = parseInt(id.split(':')[2], 10);
        if (idx === room.puzzle.data.correctIndex) {
            await escSolveAndAdvance(interaction, ctx);
        } else {
            await interaction.reply({ content: '❌ Wrong symbol — the gate stays shut.', ephemeral: true });
        }
        return;
    }

    if (id.startsWith('esc:sequence:')) {
        const symbol = id.split(':')[2];
        const { sequence, pressed } = room.puzzle.data;
        pressed.push(symbol);
        const idx = pressed.length - 1;
        if (sequence[idx] !== symbol) {
            room.puzzle.data.pressed = [];
            await interaction.reply({ content: '❌ Wrong symbol — sequence reset. Try again.', ephemeral: true });
            return;
        }
        if (pressed.length === sequence.length) {
            await escSolveAndAdvance(interaction, ctx);
        } else {
            await interaction.reply({ content: `✅ ${pressed.length}/${sequence.length} correct so far...`, ephemeral: true });
        }
        return;
    }

    if (id === 'esc:blackbox:open') {
        const modal = new ModalBuilder().setCustomId('esc:blackbox_modal').setTitle('⚙️ Submit the Output');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('esc_blackbox_answer').setLabel('Output number').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10),
        ));
        await interaction.showModal(modal);
        return;
    }

    if (id.startsWith('esc:witness:')) {
        const idx = parseInt(id.split(':')[2], 10);
        if (idx === room.puzzle.data.correctIndex) {
            await escSolveAndAdvance(interaction, ctx);
        } else {
            await interaction.reply({ content: '❌ Not quite — re-check the statements against the rule.', ephemeral: true });
        }
        return;
    }

    if (id === 'esc:split:open') {
        const modal = new ModalBuilder().setCustomId('esc:split_modal').setTitle('🔐 Enter the Gate Code');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('esc_split_answer').setLabel('4-digit code').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(8),
        ));
        await interaction.showModal(modal);
        return;
    }
}

async function handleEscVaultDial(interaction) {
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const { progress } = ctx;
    const room = escCurrentRoom(progress);
    if (!room || room.puzzle.type !== 'vault') { await interaction.reply({ content: '❌ Not a vault puzzle.', ephemeral: true }); return; }
    const dialIndex = parseInt(interaction.customId.split(':')[3], 10);
    room.puzzle.data.guess[dialIndex] = parseInt(interaction.values[0], 10);
    await interaction.update({ embeds: [escProgressEmbed(progress)], components: escPuzzleComponents(progress) });
}

async function handleEscCipherModal(interaction) {
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const room = escCurrentRoom(ctx.progress);
    if (!room || room.puzzle.type !== 'cipher') { await interaction.reply({ content: '❌ Not a cipher puzzle.', ephemeral: true }); return; }
    const guess = interaction.fields.getTextInputValue('esc_cipher_answer').trim().toUpperCase();
    if (guess === room.puzzle.data.answer) {
        await escSolveAndAdvance(interaction, ctx);
    } else {
        await interaction.reply({ content: '❌ Incorrect. The cipher remains unsolved.', ephemeral: true });
    }
}

async function handleEscBlackboxModal(interaction) {
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const room = escCurrentRoom(ctx.progress);
    if (!room || room.puzzle.type !== 'blackbox') { await interaction.reply({ content: '❌ Not a black-box puzzle.', ephemeral: true }); return; }
    const guess = interaction.fields.getTextInputValue('esc_blackbox_answer').replace(/[^0-9-]/g, '');
    if (guess === room.puzzle.data.answer) {
        await escSolveAndAdvance(interaction, ctx);
    } else {
        await interaction.reply({ content: '❌ Incorrect. The machine stays silent.', ephemeral: true });
    }
}

async function handleEscSplitModal(interaction) {
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const room = escCurrentRoom(ctx.progress);
    if (!room || room.puzzle.type !== 'split') { await interaction.reply({ content: '❌ Not a gate-code puzzle.', ephemeral: true }); return; }
    const guess = interaction.fields.getTextInputValue('esc_split_answer').replace(/\D/g, '');
    if (guess === room.puzzle.data.code) {
        await escSolveAndAdvance(interaction, ctx);
    } else {
        await interaction.reply({ content: '❌ Incorrect code. The gate stays shut.', ephemeral: true });
    }
}

async function handleEscFinalModal(interaction) {
    const ctx = escGetContext(interaction);
    if (!ctx) { await interaction.reply({ content: '❌ No active puzzle found for you.', ephemeral: true }); return; }
    const { progress } = ctx;
    if (!escAtFinalPuzzle(progress)) { await interaction.reply({ content: '❌ No active final puzzle.', ephemeral: true }); return; }

    const codeGuess = interaction.fields.getTextInputValue('esc_final_answer').trim().toUpperCase().replace(/\s+/g, '');
    const codeOk    = codeGuess === progress.finalPuzzle.answer;

    const itemGuessRaw = interaction.fields.getTextInputValue('esc_final_item');
    const itemGuess    = escNormItemAnswer(itemGuessRaw);
    const itemCorrect  = escNormItemAnswer(progress.finalPuzzle.memoryItem);
    const itemOk       = itemGuess.length >= 3 && (itemCorrect.includes(itemGuess) || itemGuess.includes(itemCorrect));

    if (codeOk && itemOk) {
        progress.finalPuzzle.solved = true;
        await interaction.update({ embeds: [escFinishedEmbed(progress)], components: [] });
        await escFinishFinalPuzzle(ctx);
    } else if (!codeOk && !itemOk) {
        await interaction.reply({ content: '❌ Wrong code, and that\'s not what you found in that room. The final door stays shut.', ephemeral: true });
    } else if (!codeOk) {
        await interaction.reply({ content: '❌ The item is right, but the code is wrong. The final door stays shut.', ephemeral: true });
    } else {
        await interaction.reply({ content: '❌ The code is right, but that\'s not what you found in that room. The final door stays shut.', ephemeral: true });
    }
}

// ── Reaction role helpers ─────────────────────────────────────────────────────

function buildRolePanelComponents(panelId, buttons) {
    const roleBtns = buttons.map(b =>
        new ButtonBuilder()
            .setCustomId(`rr:role:${panelId}:${b.roleId}`)
            .setLabel(b.label)
            .setEmoji(b.emoji)
            .setStyle(ButtonStyle.Secondary)
    );
    const editBtn = new ButtonBuilder()
        .setCustomId(`rr:edit:${panelId}`)
        .setLabel('✏️ Edit Panel')
        .setStyle(ButtonStyle.Primary);

    const allBtns = [...roleBtns, editBtn];
    const rows = [];
    for (let i = 0; i < allBtns.length; i += 5) {
        rows.push(new ActionRowBuilder().addComponents(...allBtns.slice(i, i + 5)));
    }
    return rows;
}

// ── Announcement Form Buttons ─────────────────────────────────────────────────

async function handleAnnFormButton(interaction) {
    const formId = interaction.customId.slice('annform_'.length);
    try {
        const docData = await firestoreGet('botConfig', `annform_${formId}`);
        if (!docData || !docData.configJson) {
            return interaction.reply({ content: '❌ This form is no longer available.', ephemeral: true });
        }
        const config = JSON.parse(docData.configJson);

        if (config.oneTime) {
            const subDoc = await firestoreGet('botConfig', `annformsub_${formId}_${interaction.user.id}`);
            if (subDoc && subDoc.submitted === 'true') {
                return interaction.reply({ content: '✅ You\'ve already submitted this form.', ephemeral: true });
            }
        }

        const modal = new ModalBuilder()
            .setCustomId(`annform_modal:${formId}`)
            .setTitle((config.formTitle || 'Form').slice(0, 45));

        const rows = (config.fields || []).slice(0, 5).map((field) => {
            const input = new TextInputBuilder()
                .setCustomId(field.id)
                .setLabel((field.label || 'Response').slice(0, 45))
                .setStyle(field.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setRequired(!!field.required);
            if (field.placeholder) input.setPlaceholder(field.placeholder.slice(0, 100));
            return new ActionRowBuilder().addComponents(input);
        });

        if (!rows.length) return interaction.reply({ content: '❌ This form has no fields configured.', ephemeral: true });
        modal.addComponents(...rows);
        await interaction.showModal(modal);
    } catch (err) {
        console.error('[BeastBot] annform button error:', err);
        await interaction.reply({ content: '❌ An error occurred. Please try again.', ephemeral: true }).catch(() => {});
    }
}

async function handleAnnFormModalSubmit(interaction) {
    const formId = interaction.customId.slice('annform_modal:'.length);
    try {
        const docData = await firestoreGet('botConfig', `annform_${formId}`);
        if (!docData || !docData.configJson) {
            return interaction.reply({ content: '❌ This form is no longer available.', ephemeral: true });
        }
        const config = JSON.parse(docData.configJson);
        const user   = interaction.user;
        const member = interaction.member;
        const display = member?.displayName || user.username;

        const fieldLines = (config.fields || []).map((field) => {
            let value = '';
            try { value = interaction.fields.getTextInputValue(field.id).trim(); } catch {}
            return `**${field.label || 'Response'}**\n${value || '*(empty)*'}`;
        });

        let avatarUrl;
        try { avatarUrl = user.displayAvatarURL({ size: 64 }); } catch {}

        const embed = {
            color: 0x5865f2,
            author: avatarUrl ? { name: display, icon_url: avatarUrl } : { name: display },
            title: (config.formTitle || 'Form Submission').slice(0, 256),
            description: fieldLines.join('\n\n'),
            footer: { text: `User ID: ${user.id}` },
            timestamp: new Date().toISOString(),
        };

        // Support both old single destChannelId and new destChannelIds array
        const destIds = Array.isArray(config.destChannelIds) ? config.destChannelIds
            : config.destChannelId ? [config.destChannelId] : [];
        for (const cid of destIds) {
            const destChannel = await client.channels.fetch(cid).catch(() => null);
            if (destChannel) await destChannel.send({ embeds: [embed] }).catch(() => {});
        }
        if (config.dmSubmitter) {
            await user.send({ embeds: [embed] }).catch(() => {});
        }

        if (config.oneTime) {
            await firestoreSet('botConfig', `annformsub_${formId}_${user.id}`, {
                submitted: 'true',
                submittedAt: new Date().toISOString(),
            });
        }

        const confirmMsg = (config.confirmMsg || '✅ Your response has been submitted!').slice(0, 500);
        await interaction.reply({ content: confirmMsg, ephemeral: true });
    } catch (err) {
        console.error('[BeastBot] annform modal submit error:', err);
        await interaction.reply({ content: '❌ An error occurred while submitting. Please try again.', ephemeral: true }).catch(() => {});
    }
}

// ── Role picker button handler ────────────────────────────────────────────────

async function handleRolePick(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const autoDelete = () => setTimeout(() => interaction.deleteReply().catch(() => {}), 10_000);
    try {
        // custom_id format: rolepick:<pickerId>:<groupId>:<roleId>
        const parts = interaction.customId.split(':');
        const pickerId = parts[1];
        const groupId = parts[2];
        const roleId = parts[3];

        const docData = await firestoreGet('botConfig', 'rolePickers');
        if (!docData?.configJson) {
            await interaction.editReply({ content: '❌ Role picker config not found.' });
            return autoDelete();
        }
        const pickers = JSON.parse(docData.configJson);
        const picker = pickers.find((p) => p.id === pickerId);
        if (!picker) {
            await interaction.editReply({ content: '❌ Role picker not found.' });
            return autoDelete();
        }

        const group = picker.groups.find((g) => g.id === groupId);
        if (!group) {
            await interaction.editReply({ content: '❌ Role group not found.' });
            return autoDelete();
        }

        const member = await interaction.guild.members.fetch(interaction.user.id);
        const allGroupRoleIds = picker.groups.flatMap((g) => g.buttons.map((b) => b.roleId)).filter(Boolean);
        const hasRole = member.roles.cache.has(roleId);
        const roleName = interaction.guild.roles.cache.get(roleId)?.name || 'role';

        if (hasRole) {
            await member.roles.remove(roleId);
            await interaction.editReply({ content: `✅ Removed the **${roleName}** role.` });
        } else {
            const toRemove = allGroupRoleIds.filter((id) => id !== roleId && member.roles.cache.has(id));
            if (toRemove.length) await member.roles.remove(toRemove);
            await member.roles.add(roleId);
            await interaction.editReply({ content: `✅ You now have the **${roleName}** role!` });
        }
        autoDelete();
    } catch (err) {
        console.error('[rolepick] error:', err);
        await interaction.editReply({ content: '❌ Failed to update your roles. Make sure the bot has permission to manage this role.' });
        autoDelete();
    }
}

// ── Button interactions ───────────────────────────────────────────────────────

client.on('interactionCreate', async (interaction) => {
    // ── Recorder (recorder.js) — /record plus rec: buttons and modals (some live in DMs) ──
    if ((interaction.isChatInputCommand() && isRecorderCommand(interaction.commandName))
        || ((interaction.isButton() || interaction.isModalSubmit()) && isRecorderInteraction(interaction))) {
        if (botFeatures.recorder === false) {
            return interaction.reply({ content: 'Recording is currently turned off.', flags: 64 });
        }
        const run = interaction.isChatInputCommand() ? handleRecorderCommand : handleRecorderInteraction;
        return run(interaction).catch(e => {
            console.error('[Recorder] interaction failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong, try again in a moment.', flags: 64 }).catch(() => {});
        });
    }

    // ── VC Ping (vcping.js) ──────────────────────────────────────────────────
    if (interaction.isChatInputCommand() && isVcPingCommand(interaction.commandName)) {
        if (botFeatures.vcPing === false) {
            return interaction.reply({ content: 'VC Ping is currently turned off.', flags: 64 });
        }
        return handleVcPingCommand(interaction).catch(e => {
            console.error('[VcPing] command failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong, try again in a moment.', flags: 64 }).catch(() => {});
        });
    }

    // ── Voice streaks ────────────────────────────────────────────────────────
    if (interaction.isAutocomplete() && isStreakCommand(interaction.commandName)) {
        return handleStreakAutocomplete(interaction).catch(e => console.error('[Streaks] autocomplete failed:', e.message));
    }
    if (interaction.isChatInputCommand() && isStreakCommand(interaction.commandName)) {
        if (botFeatures.voiceStreaks === false) {
            return interaction.reply({ content: 'Voice streaks are currently disabled.', flags: 64 });
        }
        return handleStreakCommand(interaction).catch(e => {
            console.error('[Streaks] command failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong — try again in a moment.', flags: 64 }).catch(() => {});
        });
    }
    if (interaction.isButton() && isStreakButton(interaction.customId)) {
        return handleStreakButton(interaction).catch(e => console.error('[Streaks] button failed:', e.message));
    }

    // ── The Pond ─────────────────────────────────────────────────────────────
    if (interaction.isChatInputCommand() && isPondCommand(interaction.commandName)) {
        if (botFeatures.pondFrogs === false) {
            return interaction.reply({ content: 'The Pond is currently disabled.', ephemeral: true });
        }
        return handlePondInteraction(interaction);
    }
    if (interaction.isButton() && isPondButton(interaction.customId)) {
        if (botFeatures.pondFrogs === false) {
            return interaction.reply({ content: 'The Pond is currently disabled.', ephemeral: true });
        }
        return handlePondButtonInteraction(interaction);
    }
    if (interaction.isModalSubmit() && isPondModal(interaction.customId)) {
        if (botFeatures.pondFrogs === false) {
            return interaction.reply({ content: 'The Pond is currently disabled.', ephemeral: true });
        }
        return handlePondModalInteraction(interaction);
    }

    // ── Casino panel (casino.js) — buttons, modals and user pickers all use cas: ──
    if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isUserSelectMenu()) && isCasinoInteraction(interaction)) {
        if (botFeatures.casino === false) {
            return interaction.reply({ content: 'The casino is currently closed.', flags: 64 });
        }
        return handleCasinoInteraction(interaction).catch(e => {
            console.error('[Casino] interaction failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong — try again in a moment.', flags: 64 }).catch(() => {});
        });
    }

    // Merch drops: the Notify me button toggles the Drops role
    if (isDropInteraction(interaction)) {
        return handleDropInteraction(interaction).catch(e => {
            console.error('[Drops] button failed:', e.message);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: 'Could not change your Drops role, try again in a moment.', flags: 64 }).catch(() => {});
        });
    }

    // ── Planned sessions (sessions.js) — panel + per-session tools all use ses: ──
    if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu())
        && isSessionInteraction(interaction)) {
        if (botFeatures.sessions === false) {
            return interaction.reply({ content: 'Sessions are currently turned off.', flags: 64 });
        }
        return handleSessionInteraction(interaction).catch(e => {
            console.error('[Sessions] interaction failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong, try again in a moment.', flags: 64 }).catch(() => {});
        });
    }

    // ── Custom VC panel (create / edit / lock / hand over / ask to join) ──────
    if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu())
        && interaction.customId.startsWith('cvc:')) {
        return handleCustomVcInteraction(interaction).catch(e => {
            console.error('[CustomVC] interaction failed:', e);
            if (!interaction.replied && !interaction.deferred) interaction.reply({ content: '❌ Something went wrong, try again in a moment.', allowedMentions: { parse: [] } }).then(() => setTimeout(() => interaction.deleteReply().catch(() => {}), 8000)).catch(() => {});
        });
    }

    // ── Announcement form buttons / modal submits ─────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('annform_')) {
        return handleAnnFormButton(interaction);
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith('annform_modal:')) {
        return handleAnnFormModalSubmit(interaction);
    }

    // ── Announcement draft approval buttons / modal ───────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('annapprove:')) {
        return handleAnnounceApprove(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('annedit:')) {
        return handleAnnounceEditButton(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('annreject:')) {
        return handleAnnounceReject(interaction);
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith('annedit_modal:')) {
        return handleAnnounceEditModal(interaction);
    }

    // ── Role picker buttons ───────────────────────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('rolepick:')) {
        return handleRolePick(interaction);
    }

    // ── Security: mod-channel Release button ──────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('secrelease:')) {
        if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
        const caseId  = interaction.customId.slice('secrelease:'.length);
        const caseObj = securityCases.get(caseId);
        if (!caseObj) { await interaction.reply({ content: '❌ Case not found (may already be released).', flags: 64 }); return; }
        await interaction.deferUpdate();
        await releaseSecurityRestriction(interaction.guild, caseObj.userId, 'Released via mod-channel button', interaction.user.id);
        await interaction.message.edit({ components: [] }).catch(() => {});
        await interaction.followUp({ content: `✅ Released <@${caseObj.userId}>.`, flags: 64 }).catch(() => {});
        return;
    }

    // ── "Party!" context-menu command ─────────────────────────────────────────
    if (interaction.isMessageContextMenuCommand() && interaction.commandName === 'Party!') {
        await interaction.reply({ content: '🥳 Party time!', flags: MessageFlags.Ephemeral });
        await partyReact(interaction.targetMessage);
        return;
    }

    // ── Security: "Report Message" context-menu command opens a modal ────────
    if (interaction.isMessageContextMenuCommand() && interaction.commandName === 'Report Message') {
        const msg = interaction.targetMessage;
        const modal = new ModalBuilder()
            .setCustomId(`report_modal:${msg.author.id}:${msg.id}`)
            .setTitle('Report this message')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('category')
                        .setLabel('Category: harassment, spam, dm, or other')
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder('harassment / spam / dm / other')
                        .setRequired(true),
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('explanation')
                        .setLabel('What happened?')
                        .setStyle(TextInputStyle.Paragraph)
                        .setMaxLength(1000)
                        .setRequired(true),
                ),
            );
        await interaction.showModal(modal);
        return;
    }

    // ── Security: report-modal submit ─────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId.startsWith('report_modal:')) {
        const [, targetId, msgId] = interaction.customId.split(':');
        const categoryRaw  = interaction.fields.getTextInputValue('category').trim().toLowerCase();
        const category     = ['harassment', 'spam', 'dm', 'other'].includes(categoryRaw) ? categoryRaw : 'other';
        const explanation  = interaction.fields.getTextInputValue('explanation');
        const targetUser   = await client.users.fetch(targetId).catch(() => null);
        const messageLink  = interaction.guildId ? `https://discord.com/channels/${interaction.guildId}/${interaction.channelId}/${msgId}` : null;
        await interaction.deferReply({ flags: 64 });
        await submitReport({
            interaction, reporterId: interaction.user.id, targetId,
            targetTag: targetUser?.tag || targetUser?.username || targetId,
            category, explanation, messageLink,
        });
        return;
    }

    // ── Slash commands ───────────────────────────────────────────────────────
    if (interaction.isChatInputCommand()) {

        // ── /imposter ────────────────────────────────────────────────────────
        if (interaction.commandName === 'imposter') {
            const sub = interaction.options.getSubcommand();

            if (sub === 'start') {
                if (botFeatures.imposterGame === false) {
                    return interaction.reply({ content: 'The Imposter game is currently disabled.', ephemeral: true });
                }
                const existing = imposterGames.get(IMPOSTER_CHANNEL_ID);
                if (existing && existing.phase !== 'ended') {
                    return interaction.reply({ content: `A game is already running in <#${IMPOSTER_CHANNEL_ID}>! Use \`/imposter stop\` to end it first.`, ephemeral: true });
                }

                const qPair = IMPOSTER_QUESTIONS[Math.floor(Math.random() * IMPOSTER_QUESTIONS.length)];

                const game = {
                    channelId: IMPOSTER_CHANNEL_ID,
                    hostId: interaction.user.id,
                    phase: 'lobby',
                    players: new Map(),
                    realQuestion: qPair.real,
                    altQuestion: qPair.alt,
                    impostorId: null,
                    lobbyMsgId: null,
                    gameMsgId: null,
                    hostMsgId: null,
                    lobbyTimer: null,
                };
                imposterGames.set(IMPOSTER_CHANNEL_ID, game);

                game.players.set(interaction.user.id, {
                    name: interaction.member?.displayName || interaction.user.username,
                    answer: null,
                    vote: null,
                    order: 1,
                });
                imposterPlayerMap.set(interaction.user.id, IMPOSTER_CHANNEL_ID);

                const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
                if (!channel) return interaction.reply({ content: 'Could not find the imposter game channel.', ephemeral: true });

                const msg = await channel.send({ embeds: [impLobbyEmbed(game)], components: impLobbyComponents() });
                game.lobbyMsgId = msg.id;
                game.gameMsgId = msg.id;

                game.lobbyTimer = setTimeout(async () => {
                    if (imposterGames.get(IMPOSTER_CHANNEL_ID) === game && game.phase === 'lobby') {
                        await impEndGame(game, channel, null);
                    }
                }, IMP_LOBBY_TIMEOUT_MS);

                await interaction.reply({ content: `Game lobby created in <#${IMPOSTER_CHANNEL_ID}>! Join and wait for you to start.`, ephemeral: true });
                return;
            }

            if (sub === 'stop') {
                const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
                if (!game || game.phase === 'ended') {
                    return interaction.reply({ content: 'No active game to stop.', ephemeral: true });
                }
                if (!impIsHost(interaction, game)) {
                    return interaction.reply({ content: 'Only the host or a moderator can stop the game.', ephemeral: true });
                }
                await interaction.deferReply({ ephemeral: true });
                const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
                const byName = interaction.member?.displayName || interaction.user.username;
                if (channel) await impEndGame(game, channel, byName);
                await interaction.editReply({ content: 'Game ended.' });
                return;
            }

            if (sub === 'clear') {
                const isMod = interaction.user.id === OWNER_DISCORD_ID || interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
                const activeGame = imposterGames.get(IMPOSTER_CHANNEL_ID);
                const isHost = activeGame && interaction.user.id === activeGame.hostId;
                if (!isMod && !isHost) {
                    return interaction.reply({ content: 'Only the host or a moderator can clear the channel.', ephemeral: true });
                }
                await interaction.deferReply({ ephemeral: true });
                const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
                if (!channel) { await interaction.editReply({ content: 'Could not find the imposter channel.' }); return; }

                let deleted = 0;
                // Bulk delete in batches of 100 (Discord limit; only works for messages < 14 days old)
                let fetched;
                do {
                    fetched = await channel.messages.fetch({ limit: 100 });
                    if (fetched.size === 0) break;
                    const result = await channel.bulkDelete(fetched, true).catch(() => null);
                    deleted += result?.size ?? 0;
                    if (fetched.size < 100) break;
                } while (fetched.size > 0);

                await interaction.editReply({ content: `✅ Cleared **${deleted}** message${deleted === 1 ? '' : 's'} from the imposter channel.` });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
                return;
            }

            if (sub === 'help') {
                const sampleQuestions = IMPOSTER_QUESTIONS.slice(0, 3)
                    .map((q, i) => `**${i + 1}.** Real: *"${q.real}"*\n      Alt: *"${q.alt}"*`)
                    .join('\n');
                return interaction.reply({
                    ephemeral: true,
                    embeds: [{
                        color: 0xff4444,
                        title: '🔴 The Imposter — Help & Info',
                        fields: [
                            {
                                name: '📖 How to play',
                                value: '1. `/imposter start` → players join lobby\n2. Host presses **Start Game** → everyone gets a question via DM\n3. Press **Submit Answer** in <#' + IMPOSTER_CHANNEL_ID + '>\n4. Host presses **Reveal Answers** when ready\n5. Each player explains their answer (free chat, follow the order shown)\n6. Host presses **Start Voting** → click who you think is the Imposter\n7. Host presses **Reveal Imposter** (or auto-reveals when all vote)',
                            },
                            {
                                name: '❓ How questions work',
                                value: 'Questions are **hardcoded** in `discord-bot/index.js` — the `IMPOSTER_QUESTIONS` array (~line 72). There are currently **' + IMPOSTER_QUESTIONS.length + ' question pairs**.\n\nEach pair has a `real` question (everyone gets this) and an `alt` question (the imposter gets this instead).\n\nSample pairs:\n' + sampleQuestions,
                            },
                            {
                                name: '✏️ Adding / editing questions (without AI)',
                                value: '1. Open `discord-bot/index.js` in any text editor\n2. Find the `IMPOSTER_QUESTIONS` array near the top\n3. Add/edit/remove `{ real: "...", alt: "..." }` entries\n4. Save the file, then run `/redeploy` in Discord (or `git push` — auto-deploys)',
                            },
                            {
                                name: '⚡ Commands',
                                value: '`/imposter start` — start a game\n`/imposter stop` — end current game\n`/imposter help` — this message\n`/redeploy` — redeploy the bot with latest code (owner only)',
                            },
                        ],
                    }],
                });
            }
        }

        // ── /traitors ─────────────────────────────────────────────────────────
        if (interaction.commandName === 'traitors') {
            const sub = interaction.options.getSubcommand();

            if (sub === 'start') {
                if (botFeatures.traitorsGame === false) {
                    await interaction.reply({ content: 'The Traitors game is currently disabled.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                const existing = traitorGames.get(TRT_CHANNEL_ID);
                if (existing && existing.phase !== 'ended') {
                    await interaction.reply({ content: `A game is already running in <#${TRT_CHANNEL_ID}>! Use \`/traitors stop\` to end it first.`, ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
                if (!channel) {
                    await interaction.reply({ content: 'Could not find the Traitors game channel.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }

                const game = {
                    channelId: TRT_CHANNEL_ID,
                    hostId: interaction.user.id,
                    phase: 'lobby',
                    round: 0,
                    players: new Map(),
                    traitorIds: new Set(),
                    faithfulIds: new Set(),
                    nightVotes: new Map(),
                    nightMurdered: null,
                    shieldedPlayerId: null,
                    recruitPending: false,
                    recruitTarget: null,
                    dmFailedIds: new Set(),
                    banishmentVotes: new Map(),
                    statusMsgId: null,
                    hostMsgId: null,
                    voteMsgId: null,
                    lobbyTimer: null,
                    phaseTimer: null,
                    discussionWarningTimers: [],
                    recruitTimer: null,
                    options: { hiddenRoleReveal: false, shieldChallenge: false, recruitmentTwist: true },
                    log: { murders: [], banishments: [], recruitments: [] },
                };
                traitorGames.set(TRT_CHANNEL_ID, game);

                game.players.set(interaction.user.id, {
                    name: interaction.member?.displayName || interaction.user.username,
                    role: null,
                    alive: true,
                    order: 1,
                });
                traitorPlayerMap.set(interaction.user.id, TRT_CHANNEL_ID);

                const msg = await channel.send({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
                game.statusMsgId = msg.id;

                game.lobbyTimer = setTimeout(async () => {
                    if (traitorGames.get(TRT_CHANNEL_ID) === game && game.phase === 'lobby') {
                        await trtEndGame(game, channel, null, null);
                        await channel.send({ embeds: [{ color: 0x6b7280, description: '⏰ Lobby timed out with no game started.' }] }).catch(() => {});
                    }
                }, TRT_LOBBY_TIMEOUT_MS);

                await interaction.reply({ content: `Game lobby created in <#${TRT_CHANNEL_ID}>! Join up.`, ephemeral: true });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 8000);
                return;
            }

            if (sub === 'stop') {
                const game = traitorGames.get(TRT_CHANNEL_ID);
                if (!game || game.phase === 'ended') {
                    await interaction.reply({ content: 'No active Traitors game.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                if (!trtIsHost(interaction, game)) {
                    await interaction.reply({ content: 'Only the host or a moderator can stop the game.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                await interaction.deferReply({ ephemeral: true });
                const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
                const byName  = interaction.member?.displayName || interaction.user.username;
                if (channel) await trtEndGame(game, channel, null, byName);
                await interaction.editReply({ content: 'Game ended.' });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                return;
            }

            if (sub === 'status') {
                const game = traitorGames.get(TRT_CHANNEL_ID);
                if (!game || game.phase === 'ended') {
                    await interaction.reply({ content: 'No active Traitors game.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                await interaction.reply({ embeds: [trtStatusEmbed(game)], ephemeral: true });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 20000);
                return;
            }

            if (sub === 'help') {
                await interaction.reply({
                    ephemeral: true,
                    embeds: [{
                        color: 0x1a0a2e,
                        title: '🗡️ The Traitors — How to Play',
                        fields: [
                            {
                                name: '🎭 The Setup',
                                value: 'Players are secretly assigned as **Traitors** or **Faithfuls**. Traitors know each other; Faithfuls do not know who anyone is.',
                            },
                            {
                                name: '🌙 Night Phase',
                                value: 'Traitors receive a DM with a secret vote: **Murder** a Faithful (eliminating them) or **Recruit** one (if the Recruitment Twist option is on and only 1 Traitor remains with 4+ players).',
                            },
                            {
                                name: '🌅 Morning Phase',
                                value: 'The channel announces whether someone was found dead, or the castle is safe. Players discuss who they suspect.',
                            },
                            {
                                name: '⚖️ Discussion & Banishment',
                                value: 'After a 5-min discussion, everyone votes to **banish** a player. The player with the most votes is banished. A tie means no one is banished.',
                            },
                            {
                                name: '🏆 Win Conditions',
                                value: '**Faithfuls win:** All Traitors are banished.\n**Traitors win:** Traitors equal or outnumber Faithfuls.',
                            },
                            {
                                name: '⚙️ Options (set in lobby)',
                                value: '• **Hidden Role Reveal** — roles only revealed at game end\n• **Shield Challenge** — one Faithful is secretly shielded each night\n• **Recruitment Twist** — lone Traitor may recruit a Faithful (on by default)',
                            },
                            {
                                name: '⚡ Commands',
                                value: '`/traitors start` — start a lobby\n`/traitors stop` — end the game\n`/traitors status` — current phase info\n`/traitors clear` — clear the channel\n`/traitors help` — this message',
                            },
                        ],
                    }],
                });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 45000);
                return;
            }

            if (sub === 'clear') {
                const isMod = interaction.user.id === OWNER_DISCORD_ID || interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
                const activeGame = traitorGames.get(TRT_CHANNEL_ID);
                const isHost = activeGame && interaction.user.id === activeGame.hostId;
                if (!isMod && !isHost) {
                    await interaction.reply({ content: 'Only the host or a moderator can clear the channel.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                await interaction.deferReply({ ephemeral: true });
                const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
                if (!channel) {
                    await interaction.editReply({ content: 'Could not find the traitors channel.' });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }

                let deleted = 0;
                let fetched;
                do {
                    fetched = await channel.messages.fetch({ limit: 100 });
                    if (fetched.size === 0) break;
                    const result = await channel.bulkDelete(fetched, true).catch(() => null);
                    deleted += result?.size ?? 0;
                    if (fetched.size < 100) break;
                } while (fetched.size > 0);

                await interaction.editReply({ content: `✅ Cleared **${deleted}** message${deleted === 1 ? '' : 's'} from the traitors channel.` });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
                return;
            }
        }

        // ── /escaperoom ──────────────────────────────────────────────────────
        if (interaction.commandName === 'escaperoom') {
            const sub = interaction.options.getSubcommand();

            if (sub === 'start') {
                if (botFeatures.escapeRoomGame === false) {
                    await interaction.reply({ content: 'The Escape Room game is currently disabled.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                const existing = escapeGames.get(ESCAPE_CHANNEL_ID);
                if (existing && existing.phase !== 'ended') {
                    await interaction.reply({ content: `A game is already running in <#${ESCAPE_CHANNEL_ID}>! Use \`/escaperoom stop\` to end it first.`, ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
                if (!channel) {
                    await interaction.reply({ content: 'Could not find the escape room channel.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                const modeOpt = interaction.options.getString('mode') || 'coop';

                const game = {
                    channelId:        ESCAPE_CHANNEL_ID,
                    hostId:           interaction.user.id,
                    phase:            'lobby',
                    mode:             modeOpt,
                    players:          new Map(),
                    progress:         null,
                    lobbyMsgId:       null,
                    hostMsgId:        null,
                    leaderboardMsgId: null,
                    lobbyTimer:       null,
                    deadlineTimer:    null,
                    warningTimers:    [],
                    startedAt:        null,
                    deadlineTs:       null,
                };
                escapeGames.set(ESCAPE_CHANNEL_ID, game);
                game.players.set(interaction.user.id, { name: interaction.member?.displayName || interaction.user.username, progress: null });
                escapePlayerMap.set(interaction.user.id, ESCAPE_CHANNEL_ID);

                const msg = await channel.send({ embeds: [escLobbyEmbed(game)], components: escLobbyComponents() });
                game.lobbyMsgId = msg.id;

                game.lobbyTimer = setTimeout(async () => {
                    if (escapeGames.get(ESCAPE_CHANNEL_ID) === game && game.phase === 'lobby') {
                        await escEndGame(game, channel, null);
                    }
                }, ESC_LOBBY_TIMEOUT_MS);

                await interaction.reply({ content: `Lobby created in <#${ESCAPE_CHANNEL_ID}>!`, ephemeral: true });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                return;
            }

            if (sub === 'stop') {
                const game = escapeGames.get(ESCAPE_CHANNEL_ID);
                if (!game || game.phase === 'ended') {
                    await interaction.reply({ content: 'No active game to stop.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                if (!escIsHost(interaction, game)) {
                    await interaction.reply({ content: 'Only the host or a moderator can stop the game.', ephemeral: true });
                    setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                    return;
                }
                await interaction.deferReply({ ephemeral: true });
                const channel = await client.channels.fetch(ESCAPE_CHANNEL_ID).catch(() => null);
                const byName  = interaction.member?.displayName || interaction.user.username;
                if (channel) await escEndGame(game, channel, byName);
                await interaction.editReply({ content: 'Game ended.' });
                return;
            }

            if (sub === 'status') {
                const game = escapeGames.get(ESCAPE_CHANNEL_ID);
                if (!game || game.phase === 'ended') {
                    await interaction.reply({ content: 'No active game right now. Run `/escaperoom start` to begin one!', ephemeral: true });
                    return;
                }
                const embed = game.phase === 'lobby'
                    ? escLobbyEmbed(game)
                    : game.mode === 'race'
                        ? escLeaderboardEmbed(game)
                        : (escAtFinalPuzzle(game.progress) ? escFinalPuzzleEmbed(game.progress) : escProgressEmbed(game.progress));
                await interaction.reply({ embeds: [embed], ephemeral: true });
                return;
            }

            if (sub === 'help') {
                await interaction.reply({
                    ephemeral: true,
                    embeds: [{
                        color: 0x16213e,
                        title: '🔒 Escape Room — Help & Info',
                        fields: [
                            { name: '📖 How to play', value: '1. `/escaperoom start mode:<coop|race>` → players join the lobby\n2. Host presses **Start Game**\n3. **Co-op** — everyone solves puzzles together in this channel, sharing one inventory\n4. **Race** — check your **DMs** for your own randomly generated room; first to escape wins\n5. Clear vault combos, ciphers, riddles, symbol sequences, and emoji wards to escape each room' },
                            { name: '🧩 Puzzle types', value: '🔢 **Vault** — set 3 dials using the clues\n🔡 **Cipher** — decode a shifted message\n🧩 **Riddle** — pick the right answer\n✨ **Sequence** — repeat the symbol order\n🛡️ **Ward** — react with the correct emoji' },
                            { name: '⏱️ Time limit', value: `Each run has a ${ESC_TIME_LIMIT_MS / 60000}-minute time limit. Use the **Hint** button on any puzzle if you're stuck.` },
                            { name: '⚡ Commands', value: '`/escaperoom start` — start a lobby\n`/escaperoom stop` — end the game\n`/escaperoom status` — current status\n`/escaperoom help` — this message' },
                        ],
                    }],
                });
                return;
            }
        }

        // ── /redeploy ─────────────────────────────────────────────────────────
        if (interaction.commandName === 'redeploy') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                return interaction.reply({ content: 'Only the server owner can trigger a redeploy.', ephemeral: true });
            }
            await interaction.deferReply({ ephemeral: true });

            const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
            if (!GITHUB_TOKEN) {
                return interaction.editReply({ content: '❌ `GITHUB_TOKEN` env var is not set on the bot. Add it with `flyctl secrets set GITHUB_TOKEN=<your_token>` then redeploy manually once.' });
            }

            try {
                const res = await fetch('https://api.github.com/repos/KiernenIrons/TrueBeast-Website/actions/workflows/deploy-bot.yml/dispatches', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${GITHUB_TOKEN}`,
                        'Accept': 'application/vnd.github+json',
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ ref: 'main', inputs: { reason: `Triggered by ${interaction.user.username} via Discord` } }),
                });

                if (res.status === 204) {
                    await interaction.editReply({ content: '✅ Redeploy triggered! GitHub Actions is building and deploying the bot now. Takes ~2 minutes. Watch progress at: https://github.com/KiernenIrons/TrueBeast-Website/actions' });
                } else {
                    const body = await res.text().catch(() => '');
                    await interaction.editReply({ content: `❌ GitHub returned status ${res.status}. Check your GITHUB_TOKEN has \`workflow\` scope.\n\`\`\`${body.slice(0, 300)}\`\`\`` });
                }
            } catch (e) {
                await interaction.editReply({ content: `❌ Request failed: ${e.message}` });
            }
            return;
        }

        if (interaction.commandName === 'leaderboard') {
            const pickRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('lbt:xp:month').setLabel('⭐ XP').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('lbt:vc:week').setLabel('🎙️ Voice Chat').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('lbt:msg:week').setLabel('📩 Messages').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('lbranks').setLabel('❓ Help').setStyle(ButtonStyle.Primary),
            );
            const { resource } = await interaction.reply({ content: '**Choose a leaderboard:**', components: [pickRow], withResponse: true });
            leaderboardOwners.set(resource.message.id, interaction.user.id);
            return;
        }

        if (interaction.commandName === 'rank-tutorial') {
            await interaction.reply({ embeds: [buildRanksEmbed()] });
            return;
        }

        if (interaction.commandName === 'verified-tutorial') {
            const member   = interaction.member;
            const userId   = interaction.user.id;
            const isVerified = !!MEDIA_UNLOCK_ROLE_ID && !!member?.roles?.cache?.has(MEDIA_UNLOCK_ROLE_ID);
            const isRestricted = restrictedMembers.has(userId);

            const xpNow      = Math.floor(monthlyActivityScore(userId));
            const xpNeeded   = securityConfig.xpThreshold;
            const daysNow    = qualifyingDays.get(userId)?.size || 0;
            const daysNeeded = securityConfig.minDays;
            const hoursIn    = member?.joinedTimestamp ? Math.floor((Date.now() - member.joinedTimestamp) / 3600000) : 0;
            const hoursNeeded = securityConfig.minHours;
            const check = (met) => met ? '✅' : '⬜';

            let statusField;
            if (isVerified) {
                statusField = { name: 'Your status', value: '🔓 **You\'re already Verified!** Media and links are unlocked in designated channels, plus the usual community features everywhere.' };
            } else if (isRestricted) {
                statusField = { name: 'Your status', value: '⏸️ Your progress is currently **paused** under an active moderation restriction. It resumes once that\'s reviewed and released.' };
            } else {
                statusField = {
                    name: 'Your progress',
                    value: [
                        `${check(xpNow >= xpNeeded)} XP: **${xpNow} / ${xpNeeded}** (reach Silver I — see \`/rank-tutorial\`)`,
                        `${check(hoursIn >= hoursNeeded)} Time in server: **${hoursIn} / ${hoursNeeded} hours**`,
                        `${check(daysNow >= daysNeeded)} Active days: **${daysNow} / ${daysNeeded} separate days**`,
                    ].join('\n'),
                };
            }

            await interaction.reply({
                embeds: [{
                    color: 0x22c55e,
                    title: '🔓 How to get Verified',
                    description: 'New members start **text-only** — no attachments, links, GIFs, voice messages, threads, or soundboard — until they unlock 🔓 Verified. It unlocks automatically once you meet **all three**:',
                    fields: [
                        { name: '1️⃣ Reach Silver I', value: `Earn **${xpNeeded} XP** through voice chat, messages, and reactions.` },
                        { name: '2️⃣ Be in the server a while', value: `At least **${hoursNeeded} hours** since you joined.` },
                        { name: '3️⃣ Chat on separate days', value: `Real activity on **${daysNeeded} different days** — not all in one sitting.` },
                        statusField,
                        { name: 'Once you\'re Verified', value: 'Media and links unlock in designated channels, plus threads, voice messages, polls, and more everywhere else.' },
                        { name: 'Good to know', value: 'Only one message per minute counts toward this (no spamming your way there), and progress pauses if you\'re timed out or under review.' },
                    ],
                    footer: { text: 'Run this again anytime to check your progress.' },
                }],
            });
            return;
        }

        if (interaction.commandName === 'wall-of-shame') {
            const shameList = countingState.wallOfShame.length
                ? countingState.wallOfShame.slice(0, 15).map((e, i) => `${i + 1}. <@${e.userId}> — **${e.highest}**`).join('\n')
                : 'No ruins yet — keep counting!';
            await interaction.reply({ embeds: [{
                color: 0x4ade80,
                title: '💯 Counting Stats',
                fields: [
                    { name: '🔢 Current Count', value: `**${countingState.current}**`, inline: true },
                    { name: '🏆 All-Time Record', value: `**${countingState.record}**`, inline: true },
                    { name: '🪦 Wall of Shame', value: shameList },
                ],
            }] });
            return;
        }

        if (interaction.commandName === 'resetcounting') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            countingState.current = 0;
            countingState.lastUserId = null;
            countingState.record = 0;
            countingState.wallOfShame = [];
            await saveCountingQuick();
            await interaction.reply({ content: '✅ Counting game reset to zero.', ephemeral: true });
            return;
        }

        if (interaction.commandName === 'set-counter') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const num = interaction.options.getInteger('number');
            countingState.current = num;
            countingState.lastUserId = null; // anyone can send next number
            if (num > countingState.record) countingState.record = num;
            await interaction.reply({ content: `✅ Count set to **${num}**. Next number is **${num + 1}**.`, ephemeral: true });
            saveCountingQuick().catch(() => {});
            return;
        }

        // ── /xp ──────────────────────────────────────────────────────────────
        if (interaction.commandName === 'xp') {
            const isMod = interaction.user.id === OWNER_DISCORD_ID || interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
            if (!isMod) {
                await interaction.reply({ content: '❌ Only the owner or moderators can adjust XP.', ephemeral: true });
                setTimeout(() => interaction.deleteReply().catch(() => {}), 6000);
                return;
            }
            const sub    = interaction.options.getSubcommand();
            const target = interaction.options.getUser('user');
            const amount = interaction.options.getInteger('amount');
            const today  = todayStr();

            const bData = voiceBonusXp.get(target.id) || { total: 0, days: new Map() };
            if (sub === 'give') {
                bData.total += amount;
                bData.days.set(today, (bData.days.get(today) || 0) + amount);
                voiceBonusXp.set(target.id, bData);
                const newTotal = monthlyActivityScore(target.id);
                const member = await interaction.guild.members.fetch(target.id).catch(() => null);
                if (member) assignVoiceRank(member, newTotal).catch(() => {});
                await interaction.reply({ content: `✅ Gave **${amount} XP** to <@${target.id}>. They now have **${newTotal} XP** this month.` });
            } else {
                const deduct = Math.min(amount, bData.total);
                bData.total = Math.max(0, bData.total - amount);
                const todayVal = bData.days.get(today) || 0;
                bData.days.set(today, Math.max(0, todayVal - amount));
                voiceBonusXp.set(target.id, bData);
                const newTotal = monthlyActivityScore(target.id);
                const member = await interaction.guild.members.fetch(target.id).catch(() => null);
                if (member) assignVoiceRank(member, newTotal).catch(() => {});
                await interaction.reply({ content: `✅ Removed **${deduct} XP** from <@${target.id}>. They now have **${newTotal} XP** this month.` });
            }
            return;
        }

        // ── /counting-set-record ─────────────────────────────────────────────
        if (interaction.commandName === 'counting-set-record') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const num = interaction.options.getInteger('number');
            countingState.record = num;
            await saveCountingQuick();
            await interaction.reply({ content: `✅ All-time record set to **${num}**.`, ephemeral: true });
            return;
        }

        // ── /counting-add-shame ──────────────────────────────────────────────
        if (interaction.commandName === 'counting-add-shame') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const user = interaction.options.getUser('user');
            const highest = interaction.options.getInteger('highest_fail');
            const existing = countingState.wallOfShame.find(e => e.userId === user.id);
            if (existing) {
                existing.highest = highest;
            } else {
                countingState.wallOfShame.push({ userId: user.id, highest });
            }
            countingState.wallOfShame.sort((a, b) => b.highest - a.highest);
            await saveCountingQuick();
            await interaction.reply({ content: `✅ <@${user.id}> set on wall of shame — highest fail: **${highest}**.`, ephemeral: true });
            return;
        }

        // ── /counting-remove-shame ───────────────────────────────────────────
        if (interaction.commandName === 'counting-remove-shame') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const user = interaction.options.getUser('user');
            const before = countingState.wallOfShame.length;
            countingState.wallOfShame = countingState.wallOfShame.filter(e => e.userId !== user.id);
            const removed = before - countingState.wallOfShame.length;
            if (removed > 0) {
                await saveCountingQuick();
                await interaction.reply({ content: `✅ Removed <@${user.id}> from the wall of shame.`, ephemeral: true });
            } else {
                await interaction.reply({ content: `<@${user.id}> is not on the wall of shame.`, ephemeral: true });
            }
            return;
        }

        // ── /reset-ranks ─────────────────────────────────────────────────────
        if (interaction.commandName === 'apex-grant') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const target = interaction.options.getUser('user');
            const count  = interaction.options.getInteger('count');
            const ach    = rankAchievements.get(target.id) || { highestRankIdx: 0, apexCount: 0, hitApexThisMonth: false };
            ach.apexCount = count;
            rankAchievements.set(target.id, ach);
            await saveRankAchievements(target.id, ach);
            saveDiscordBackup().catch(() => {});
            await interaction.reply({ content: `✅ Set **${target.username}**'s Apex count to **${count}**. Their \`/me\` card will now show 👑${count}.`, ephemeral: true });
            return;
        }

        if (interaction.commandName === 'adjust-stats') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const target   = interaction.options.getUser('user');
            const stat     = interaction.options.getString('stat');
            const newValue = interaction.options.getInteger('value');
            const uid      = target.id;

            // Trim a days Map so its sum equals newTotal, removing from most recent days first.
            function trimDaysMap(daysMap, newTotal) {
                let current = 0;
                for (const v of daysMap.values()) current += v;
                if (newTotal >= current) return; // nothing to trim
                let excess = current - newTotal;
                const sorted = [...daysMap.keys()].sort().reverse(); // newest first
                for (const day of sorted) {
                    if (excess <= 0) break;
                    const dayCount = daysMap.get(day);
                    if (dayCount <= excess) { daysMap.delete(day); excess -= dayCount; }
                    else { daysMap.set(day, dayCount - excess); excess = 0; }
                }
            }

            let summary = '';
            if (stat === 'messages') {
                const dMap = messageDays.get(uid) || new Map();
                messageDays.set(uid, dMap);
                trimDaysMap(dMap, newValue);
                messageCounts.set(uid, newValue);
                await saveMessageDays(uid, dMap);
                // Re-sync rank with corrected score
                const member = interaction.guild.members.cache.get(uid);
                if (member) assignVoiceRank(member, monthlyActivityScore(uid)).catch(() => {});
                summary = `📨 Messages set to **${newValue}**`;
            } else if (stat === 'reactions') {
                const rMap = reactionDays.get(uid) || new Map();
                reactionDays.set(uid, rMap);
                trimDaysMap(rMap, newValue);
                summary = `💬 Reactions set to **${newValue}**`;
            } else if (stat === 'voice') {
                const vcData = voiceMinutes.get(uid) || { total: 0, days: new Map() };
                trimDaysMap(vcData.days, newValue);
                vcData.total = newValue;
                voiceMinutes.set(uid, vcData);
                // Re-sync rank with corrected score
                const member = interaction.guild.members.cache.get(uid);
                if (member) assignVoiceRank(member, monthlyActivityScore(uid)).catch(() => {});
                summary = `🎙️ Voice minutes set to **${newValue}**`;
            }

            saveDiscordBackup().catch(() => {});
            await interaction.reply({ content: `✅ **${target.username}**: ${summary}. Their \`/me\` card has been updated.`, ephemeral: true });
            return;
        }

        if (interaction.commandName === 'reset-ranks') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            const guild = interaction.guild;
            const allRankIds = VOICE_RANK_ROLES.map(r => r.id);
            const bronzeId = VOICE_RANK_ROLES[0].id;
            let reset = 0;
            for (const [, member] of guild.members.cache) {
                if (member.user.bot) continue;
                const hasRanks = member.roles.cache.filter(r => allRankIds.includes(r.id));
                if (hasRanks.size > 0) {
                    for (const [, role] of hasRanks) {
                        if (role.id !== bronzeId) await member.roles.remove(role).catch(() => {});
                    }
                }
                if (!member.roles.cache.has(bronzeId)) {
                    await member.roles.add(bronzeId).catch(() => {});
                }
                reset++;
            }
            rankAchievements.clear();
            await interaction.editReply(`✅ Reset **${reset}** members to 🥉 Bronze I. All rank achievement records cleared.`);
            return;
        }

        if (interaction.commandName === 'scanmessages') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const days = interaction.options.getInteger('days') || 30;
            await interaction.deferReply({ ephemeral: true });

            const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
            const guild = interaction.guild;
            const channels = [...guild.channels.cache.values()].filter(c =>
                c.type === ChannelType.GuildText && c.viewable
            );

            const scanned = new Map(); // userId → Map<day, count>
            let totalMessages = 0;

            for (const channel of channels) {
                let lastId = null;
                let done = false;
                while (!done) {
                    try {
                        const options = { limit: 100 };
                        if (lastId) options.before = lastId;
                        const msgs = await channel.messages.fetch(options).catch(() => null);
                        if (!msgs || msgs.size === 0) break;
                        let reachedCutoff = false;
                        for (const msg of msgs.values()) {
                            if (msg.createdTimestamp < cutoff) { reachedCutoff = true; break; }
                            if (msg.author.bot) continue;
                            const uid = msg.author.id;
                            const day = new Date(msg.createdTimestamp).toISOString().slice(0, 10);
                            if (!scanned.has(uid)) scanned.set(uid, new Map());
                            const dMap = scanned.get(uid);
                            dMap.set(day, (dMap.get(day) || 0) + 1);
                            totalMessages++;
                        }
                        if (reachedCutoff) break;
                        const oldest = [...msgs.values()].reduce((a, b) => a.createdTimestamp < b.createdTimestamp ? a : b);
                        lastId = oldest.id;
                        if (oldest.createdTimestamp < cutoff) done = true;
                    } catch { break; }
                }
            }

            // Merge scanned data — take the HIGHER of scanned vs existing for each day
            let updated = 0;
            for (const [uid, dMap] of scanned.entries()) {
                const existing = messageDays.get(uid) || new Map();
                let changed = false;
                for (const [day, count] of dMap.entries()) {
                    if ((existing.get(day) || 0) < count) {
                        existing.set(day, count);
                        changed = true;
                    }
                }
                if (changed) {
                    messageDays.set(uid, existing);
                    let total = 0;
                    for (const v of existing.values()) total += v;
                    messageCounts.set(uid, total);
                    // Re-sync rank
                    const member = guild.members.cache.get(uid);
                    if (member) assignVoiceRank(member, monthlyActivityScore(uid)).catch(() => {});
                    updated++;
                }
            }

            console.log(`[BeastBot] /scanmessages: scanned ${channels.length} channels, found ${totalMessages} msgs, updated ${updated} users`);
            await interaction.editReply(`✅ Scanned ${channels.length} channels for the last **${days} days**.\nFound **${totalMessages} messages** across all users.\nUpdated counts for **${updated} users** and re-synced their ranks.`);
            return;
        }

        if (interaction.commandName === 'rank') {
            const target = interaction.options.getUser('user') || interaction.user;
            const count  = messageCounts.get(target.id) || 0;
            const sorted = [...messageCounts.entries()].sort((a, b) => b[1] - a[1]);
            const rank   = sorted.findIndex(([id]) => id === target.id) + 1;
            const nextMilestone = MILESTONE_THRESHOLDS.find(t => t > count);
            const remaining     = nextMilestone ? nextMilestone - count : null;

            let member;
            try { member = await interaction.guild.members.fetch(target.id); } catch {}
            const name = member?.displayName || target.username;

            await interaction.reply({
                embeds: [{
                    color: 0x22c55e,
                    title: `📊 ${name}'s Stats`,
                    thumbnail: { url: target.displayAvatarURL({ dynamic: true, size: 128 }) },
                    fields: [
                        { name: '💬 Messages', value: count.toLocaleString(), inline: true },
                        { name: '📈 Rank', value: rank > 0 ? `#${rank} of ${messageCounts.size}` : 'Unranked', inline: true },
                        { name: '🎯 Next Milestone', value: remaining ? `${nextMilestone.toLocaleString()} (${remaining.toLocaleString()} to go)` : 'All milestones reached! 👑', inline: true },
                    ],
                    timestamp: new Date().toISOString(),
                }],
            });
            return;
        }

        // ── /me ───────────────────────────────────────────────────────────────
        if (interaction.commandName === 'me' || interaction.commandName === 'profile') {
            await interaction.deferReply();
            try {
                const buffer = await generateProfileImage(interaction.user.id, interaction.guild);
                const attachment = new AttachmentBuilder(buffer, { name: 'profile.png' });
                await interaction.editReply({ files: [attachment] });
            } catch (e) {
                console.error('[BeastBot] /me image failed:', e.message);
                await interaction.editReply({ content: '❌ Failed to generate profile card. Try again in a moment.' });
            }
            return;
        }

        // ── /restart ──────────────────────────────────────────────────────────
        if (interaction.commandName === 'restart') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Only the owner can restart the bot.', ephemeral: true });
                return;
            }
            await interaction.reply({ content: '🔄 Restarting bot...', ephemeral: true });
            setTimeout(() => process.exit(1), 1000);
            return;
        }

        // ── /backup-status ───────────────────────────────────────────────────
        if (interaction.commandName === 'backup-status') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const voiceTotal = [...voiceMinutes.values()].reduce((s, v) => s + v.total, 0);
            const msgTotal = [...messageCounts.values()].reduce((s, v) => s + v, 0);
            const rxTotal = [...reactionDays.values()].reduce((s, m) => { for (const v of m.values()) s += v; return s; }, 0);
            const bonusTotal = [...voiceBonusXp.values()].reduce((s, v) => s + v.total, 0);
            await interaction.reply({ ephemeral: true, embeds: [{
                title: '💾 Backup Status',
                color: 0x3b82f6,
                fields: [
                    { name: '📡 Live Backup', value: `Saving every 60s to Discord\nBackup msg: ${_discordBackupMsgId ? `\`${_discordBackupMsgId}\`` : '❌ None'}`, inline: false },
                    { name: '📅 Daily Snapshot', value: `Last: \`${_lastDailySnapshotDate || 'none'}\`\nRetention: 14 days`, inline: true },
                    { name: '🔥 Firestore Mirror', value: `Last: \`${_lastDailyFirestoreDate || 'none'}\`\nWrites/day: ~${voiceMinutes.size + rankAchievements.size + messageDays.size + 5}`, inline: true },
                    { name: '👥 Voice', value: `${voiceMinutes.size} users\n${Math.floor(voiceTotal / 60)}h ${voiceTotal % 60}m total`, inline: true },
                    { name: '💬 Messages', value: `${messageDays.size} users\n${msgTotal.toLocaleString()} total`, inline: true },
                    { name: '🏆 Ranks', value: `${rankAchievements.size} users tracked`, inline: true },
                    { name: '😀 Reactions', value: `${reactionDays.size} users\n${rxTotal.toLocaleString()} total`, inline: true },
                    { name: '🎯 Bonus XP', value: `${voiceBonusXp.size} users\n${bonusTotal.toLocaleString()} total`, inline: true },
                    { name: '🔢 Counting', value: `Current: ${countingState.current}\nRecord: ${countingState.record}\nWall: ${countingState.wallOfShame?.length || 0} entries`, inline: true },
                ],
                timestamp: new Date().toISOString(),
            }]});
            return;
        }

        // ── /backup-snapshot ─────────────────────────────────────────────────
        if (interaction.commandName === 'backup-snapshot') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            try {
                const dateStr = todayStr();
                const data = buildFullBackup();
                const buf  = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
                const file = new AttachmentBuilder(buf, { name: `daily-${dateStr}.json` });
                const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
                await ch.send({ content: `📅 Daily Snapshot — ${dateStr} (manual)`, files: [file] });
                await interaction.editReply(`✅ Snapshot saved: \`daily-${dateStr}.json\``);
            } catch (e) {
                await interaction.editReply(`❌ Snapshot failed: ${e.message}`);
            }
            return;
        }

        // ── /backup-list ─────────────────────────────────────────────────────
        if (interaction.commandName === 'backup-list') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            try {
                const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
                const msgs = await ch.messages.fetch({ limit: 50 });
                const snapshots = [];
                for (const m of msgs.values()) {
                    if (m.author.id !== client.user.id) continue;
                    for (const att of m.attachments.values()) {
                        const match = att.name.match(/^daily-(\d{4}-\d{2}-\d{2})\.json$/);
                        if (match) {
                            const age = Math.floor((Date.now() - m.createdTimestamp) / 86400000);
                            snapshots.push(`\`${match[1]}\` — ${age}d ago`);
                        }
                    }
                }
                if (snapshots.length === 0) {
                    await interaction.editReply('📅 No daily snapshots found.');
                } else {
                    await interaction.editReply(`📅 **Available Snapshots (${snapshots.length}):**\n${snapshots.join('\n')}\n\nRestore with: \`/backup-restore date:YYYY-MM-DD\``);
                }
            } catch (e) {
                await interaction.editReply(`❌ Failed: ${e.message}`);
            }
            return;
        }

        // ── /backup-restore ──────────────────────────────────────────────────
        if (interaction.commandName === 'backup-restore') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            const targetDate = interaction.options.getString('date');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
                await interaction.reply({ content: '❌ Invalid date format. Use YYYY-MM-DD.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            try {
                const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
                const msgs = await ch.messages.fetch({ limit: 50 });
                let snapshotUrl = null;
                for (const m of msgs.values()) {
                    if (m.author.id !== client.user.id) continue;
                    const att = m.attachments.find(a => a.name === `daily-${targetDate}.json`);
                    if (att) { snapshotUrl = att.url; break; }
                }
                if (!snapshotUrl) {
                    await interaction.editReply(`❌ No snapshot found for \`${targetDate}\`. Use \`/backup-list\` to see available dates.`);
                    return;
                }
                const res = await fetch(snapshotUrl);
                if (!res.ok) throw new Error(`Download failed: ${res.status}`);
                const data = await res.json();

                // Apply to in-memory state
                applyBackupToMemory(data);

                // Save as live backup immediately
                await saveDiscordBackup();

                const voiceTotal = [...voiceMinutes.values()].reduce((s, v) => s + v.total, 0);
                const msgTotal = [...messageCounts.values()].reduce((s, v) => s + v, 0);
                await interaction.editReply(
                    `✅ **Restored from \`${targetDate}\`**\n` +
                    `👥 ${voiceMinutes.size} voice users (${Math.floor(voiceTotal / 60)}h ${voiceTotal % 60}m)\n` +
                    `💬 ${messageDays.size} message users (${msgTotal.toLocaleString()} msgs)\n` +
                    `🏆 ${rankAchievements.size} rank records\n` +
                    `🔢 Counting record: ${countingState.record}`
                );
            } catch (e) {
                await interaction.editReply(`❌ Restore failed: ${e.message}`);
            }
            return;
        }

        // ── /backup-wipe ─────────────────────────────────────────────────────
        if (interaction.commandName === 'backup-wipe') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            try {
                // Clear all in-memory state
                voiceMinutes.clear();
                messageDays.clear();
                messageCounts.clear();
                rankAchievements.clear();
                reactionDays.clear();
                emojiTally.clear();
                reactionEmojiDays.clear();
                voiceBonusXp.clear();
                conversationHistory.clear();
                countingState.current = 0;
                countingState.lastUserId = null;
                countingState.record = 0;
                countingState.wallOfShame = [];

                // Save empty state as live backup
                await saveDiscordBackup();

                // Post a wipe snapshot
                const dateStr = todayStr();
                const data = buildFullBackup();
                const buf  = Buffer.from(JSON.stringify(data, null, 2), 'utf8');
                const file = new AttachmentBuilder(buf, { name: `daily-${dateStr}.json` });
                const ch   = await client.channels.fetch(BACKUP_CHANNEL_ID);
                await ch.send({ content: `📅 WIPE — ${dateStr}`, files: [file] });

                await interaction.editReply('🔥 **All data wiped.** Everyone starts at 0.\nA wipe snapshot has been saved in case you need to reference it.');
            } catch (e) {
                await interaction.editReply(`❌ Wipe failed: ${e.message}`);
            }
            return;
        }

        // ── /leavetimer ───────────────────────────────────────────────────────
        if (interaction.commandName === 'leavetimer') {
            const member = interaction.member;
            const voiceChannel = member?.voice?.channel;

            if (!voiceChannel) {
                await interaction.reply({ content: '❌ You need to be in a voice channel to use this!', ephemeral: true });
                return;
            }

            const minutes = interaction.options.getInteger('minutes');
            const reason = interaction.options.getString('reason') || 'No reason given';
            const delayMs = minutes * 60 * 1000;
            const leaveAt = Math.floor((Date.now() + delayMs) / 1000);
            const leaveTimestamp = `<t:${leaveAt}:R>`;

            // Cancel existing timer if any
            cancelLeaveTimer(member.id);

            // Find a text channel to post announcements in
            // Try the VC's associated text chat, then the interaction channel
            const textChannel = interaction.channel;

            // Set warning timeout (1 minute before, only if timer > 1 min)
            let warningTimeout = null;
            if (minutes > 1) {
                warningTimeout = setTimeout(async () => {
                    try {
                        await textChannel.send({
                            embeds: [{
                                color: 0xf59e0b,
                                description: `⏰ **1 minute left!** ${member} is leaving ${leaveTimestamp}${reason !== 'No reason given' ? ' — *' + reason + '*' : ''}`,
                            }],
                        });
                    } catch (e) { console.warn('[BeastBot] Leave timer warning failed:', e.message); }
                }, delayMs - 60000);
            }

            // Set main disconnect timeout
            const mainTimeout = setTimeout(async () => {
                try {
                    // Post farewell
                    await textChannel.send({
                        embeds: [{
                            color: 0x6b7280, // gray
                            description: `👋 **${member.displayName} has left the call**${reason !== 'No reason given' ? ' — *' + reason + '*' : ''}. See you next time!`,
                        }],
                    });
                    // Disconnect from voice
                    if (member.voice?.channel) {
                        await member.voice.disconnect();
                    }
                } catch (e) { console.warn('[BeastBot] Leave timer disconnect failed:', e.message); }
                leaveTimers.delete(member.id);
            }, delayMs);

            leaveTimers.set(member.id, {
                mainTimeout,
                warningTimeout,
                channelId: voiceChannel.id,
                textChannelId: textChannel.id,
                reason,
                minutes,
            });

            await interaction.reply({
                content: `✅ Timer set! You'll be disconnected in **${minutes} minute${minutes > 1 ? 's' : ''}**.`,
            });

            // Announce to the channel
            const timeText = minutes === 1 ? '1 minute' : `${minutes} minutes`;
            await textChannel.send({
                embeds: [{
                    color: 0x22c55e,
                    description: `🕐 **Heads up!** ${member} needs to leave in **${timeText}** (${leaveTimestamp})${reason !== 'No reason given' ? ' — *' + reason + '*' : ''}\nWrap up your conversation with them soon!`,
                }],
            });

            return;
        }

        // ── /canceltimer ──────────────────────────────────────────────────────
        if (interaction.commandName === 'canceltimer') {
            if (leaveTimers.has(interaction.user.id)) {
                cancelLeaveTimer(interaction.user.id);
                await interaction.reply({ content: '✅ Your leave timer has been cancelled.' });
            } else {
                await interaction.reply({ content: '❌ You don\'t have an active leave timer.', ephemeral: true });
            }
            return;
        }

        // ── /afk ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'afk') {
            const member = interaction.member;
            const voiceChannel = member?.voice?.channel;
            if (!voiceChannel) {
                await interaction.reply({ content: '❌ You need to be in a voice channel to go AFK!', ephemeral: true });
                return;
            }
            const reason = interaction.options.getString('reason') || 'No reason given';
            const currentNick = member.displayName;
            const afkNick = `[AFK] ${currentNick}`.slice(0, 32);
            afkUsers.set(interaction.user.id, {
                reason,
                originalNickname: currentNick,
                timestamp: Date.now(),
            });
            try { await member.setNickname(afkNick); } catch (e) { console.error('[BeastBot] Failed to set AFK nickname:', e.message); }
            await interaction.reply({
                embeds: [{
                    color: 0x22c55e,
                    description: `💤 **${currentNick}** is now AFK: *${reason}*\nI'll announce their return when they send a message.`,
                }],
            });
            return;
        }

        // ── /cleanvcs ────────────────────────────────────────────────────────
        if (interaction.commandName === 'cleanvcs') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Only the server owner can use this command.', ephemeral: true });
                return;
            }
            let deleted = 0;
            for (const [chId, vcData] of tempVoiceChannels) {
                if (vcData.deleteTimer) clearTimeout(vcData.deleteTimer);
                try {
                    const ch = client.channels.cache.get(chId);
                    if (ch) { await ch.delete('/cleanvcs command'); deleted++; }
                } catch (_) {}
                tempVoiceChannels.delete(chId);
            }
            cvcScheduleSave();
            cvcRefreshPanel(0);
            await interaction.reply({ content: `🧹 Cleaned up **${deleted}** temp voice channel(s).`, ephemeral: true });
            return;
        }

        // ── /assignbronze (TEMP — remove after confirmed working) ────────────
        if (interaction.commandName === 'assignbronze') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            const bronzeRole = interaction.guild.roles.cache.get(VOICE_RANK_ROLES[0].id);
            if (!bronzeRole) { await interaction.editReply('❌ Bronze I role not found by ID.'); return; }
            // Fresh full member fetch to make sure we have everyone
            await interaction.guild.members.fetch();
            const allRankIds = new Set(VOICE_RANK_ROLES.map(r => r.id));
            const toAssign = [...interaction.guild.members.cache.values()]
                .filter(m => !m.user.bot && !m.roles.cache.some(r => allRankIds.has(r.id)));
            await interaction.editReply(`⏳ Assigning Bronze I to **${toAssign.length}** members — this may take a minute...`);
            let success = 0, failed = 0;
            for (const member of toAssign) {
                try { await member.roles.add(bronzeRole); success++; }
                catch (_) { failed++; }
            }
            await interaction.followUp({ content: `✅ Done! **${success}** assigned, **${failed}** failed.`, ephemeral: true });
            return;
        }

        // ── /scanmessages ─────────────────────────────────────────────────────
        if (interaction.commandName === 'scanmessages') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });

            const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
            const sinceStr = new Date(since).toISOString().slice(0, 10);
            const botMember = interaction.guild.members.me;
            const channels = interaction.guild.channels.cache.filter(ch =>
                ch.isTextBased() &&
                !ch.isDMBased?.() &&
                ch.permissionsFor(botMember)?.has('ReadMessageHistory')
            );

            await interaction.editReply(`⏳ Starting scan of **${channels.size}** channels for the last 30 days...`);

            // Build fresh per-day counts from the scan
            const scanned = new Map(); // userId → Map<dateStr, count>
            let totalMsgs = 0, chDone = 0;

            for (const [, channel] of channels) {
                let lastId = null;
                let keepGoing = true;
                while (keepGoing) {
                    try {
                        const opts = { limit: 100 };
                        if (lastId) opts.before = lastId;
                        const batch = await channel.messages.fetch(opts);
                        if (batch.size === 0) break;
                        for (const [, msg] of batch) {
                            if (msg.createdTimestamp < since) { keepGoing = false; break; }
                            if (msg.author.bot) continue;
                            const ds = new Date(msg.createdTimestamp).toISOString().slice(0, 10);
                            if (!scanned.has(msg.author.id)) scanned.set(msg.author.id, new Map());
                            const dm = scanned.get(msg.author.id);
                            dm.set(ds, (dm.get(ds) || 0) + 1);
                            totalMsgs++;
                        }
                        lastId = batch.last()?.id;
                        if (batch.size < 100) break;
                    } catch (_) { break; }
                }
                chDone++;
                if (chDone % 10 === 0) {
                    await interaction.editReply(`⏳ **${chDone}/${channels.size}** channels scanned, **${totalMsgs.toLocaleString()}** messages so far...`).catch(() => {});
                }
            }

            // Merge into messageDays — overwrite dates within scan window, keep older dates
            for (const [userId, dMap] of scanned) {
                let existing = messageDays.get(userId);
                if (!existing) { existing = new Map(); messageDays.set(userId, existing); }
                for (const [k] of [...existing]) if (k >= sinceStr) existing.delete(k);
                for (const [k, v] of dMap) existing.set(k, v);
            }

            // Rebuild in-memory totals from days (so All Time stays consistent)
            for (const [userId] of scanned) {
                const dMap = messageDays.get(userId);
                if (!dMap) continue;
                let sum = 0;
                for (const v of dMap.values()) sum += v;
                if (sum > (messageCounts.get(userId) || 0)) messageCounts.set(userId, sum);
            }

            // Data persisted via Discord backup every 60s — no immediate Firestore write

            await interaction.editReply(
                `✅ Scan complete!\n` +
                `📨 **${totalMsgs.toLocaleString()}** messages across **${chDone}** channels\n` +
                `👥 **${scanned.size}** users' daily counts updated (saved in next backup cycle)`
            );
            return;
        }

        // ── /scanreactions ────────────────────────────────────────────────────
        if (interaction.commandName === 'scanreactions') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', flags: 64 });
                return;
            }
            await interaction.deferReply({ flags: 64 });

            const days = interaction.options.getInteger('days') || 2;
            const since = Date.now() - days * 24 * 60 * 60 * 1000;
            const sinceStr = new Date(since).toISOString().slice(0, 10);
            const botMember = interaction.guild.members.me;
            const channels = interaction.guild.channels.cache.filter(ch =>
                ch.isTextBased() && !ch.isDMBased?.() &&
                ch.permissionsFor(botMember)?.has('ReadMessageHistory')
            );

            await interaction.editReply(`⏳ Scanning **${channels.size}** channels for reactions over the last **${days}** day(s)...`);

            // scanned: userId → { days: Map<date, count>, emojiDays: Map<date, Map<emoji, count>> }
            const scanned = new Map();
            let totalRxs = 0, chDone = 0;

            for (const [, channel] of channels) {
                let lastId = null;
                let keepGoing = true;
                while (keepGoing) {
                    // Use discordRestFetch (AbortController) — actually cancels the HTTP request on
                    // timeout, unlike Promise.race which left Discord.js's queue blocked.
                    const params = `limit=100${lastId ? `&before=${lastId}` : ''}`;
                    const batch = await discordRestFetch(`/channels/${channel.id}/messages?${params}`);
                    if (!batch || batch.length === 0) break;
                    for (const msg of batch) {
                        const msgTs = new Date(msg.timestamp).getTime();
                        if (msgTs < since) { keepGoing = false; break; }
                        if (!msg.reactions?.length) continue;
                        const ds = msg.timestamp.slice(0, 10);
                        for (const rxn of msg.reactions) {
                            const emojiKey = rxn.emoji.id
                                ? `<:${rxn.emoji.name}:${rxn.emoji.id}>`
                                : (rxn.emoji.name || '?');
                            const emojiPath = rxn.emoji.id
                                ? encodeURIComponent(`${rxn.emoji.name}:${rxn.emoji.id}`)
                                : encodeURIComponent(rxn.emoji.name || '');
                            const users = await discordRestFetch(`/channels/${channel.id}/messages/${msg.id}/reactions/${emojiPath}?limit=100`);
                            if (!users) continue;
                            for (const rxUser of users) {
                                if (rxUser.bot) continue;
                                const uid = rxUser.id;
                                if (!scanned.has(uid)) scanned.set(uid, { days: new Map(), emojiDays: new Map() });
                                const ud = scanned.get(uid);
                                ud.days.set(ds, (ud.days.get(ds) || 0) + 1);
                                let de = ud.emojiDays.get(ds);
                                if (!de) { de = new Map(); ud.emojiDays.set(ds, de); }
                                de.set(emojiKey, (de.get(emojiKey) || 0) + 1);
                                totalRxs++;
                            }
                        }
                    }
                    lastId = batch[batch.length - 1]?.id;
                    if (batch.length < 100) break;
                }
                chDone++;
                if (chDone % 3 === 0) await interaction.editReply(`⏳ **${chDone}/${channels.size}** channels, **${totalRxs.toLocaleString()}** reactions so far...`).catch(() => {});
            }

            // Merge into in-memory state — overwrite scan-window dates, keep older
            for (const [uid, ud] of scanned) {
                let rMap = reactionDays.get(uid);
                if (!rMap) { rMap = new Map(); reactionDays.set(uid, rMap); }
                for (const [k] of [...rMap]) if (k >= sinceStr) rMap.delete(k);
                for (const [k, v] of ud.days) rMap.set(k, v);

                let eMap = emojiTally.get(uid) || new Map();
                let edMap = reactionEmojiDays.get(uid);
                if (!edMap) { edMap = new Map(); reactionEmojiDays.set(uid, edMap); }
                for (const [k] of [...edMap]) if (k >= sinceStr) edMap.delete(k);
                for (const [day, de] of ud.emojiDays) {
                    edMap.set(day, de);
                    for (const [emoji, count] of de) eMap.set(emoji, (eMap.get(emoji) || 0) + count);
                }
                emojiTally.set(uid, eMap);
            }

            // Save to Firestore
            const userIds = [...scanned.keys()];
            for (let i = 0; i < userIds.length; i += 10) {
                await Promise.allSettled(userIds.slice(i, i + 10).map(uid =>
                    saveReactionData(uid, reactionDays.get(uid) || new Map(), emojiTally.get(uid) || new Map(), reactionEmojiDays.get(uid))
                ));
            }

            await interaction.editReply(
                `✅ Reaction scan complete!\n` +
                `👍 **${totalRxs.toLocaleString()}** reactions across **${chDone}** channels\n` +
                `👥 **${scanned.size}** users' reaction data updated`
            );
            return;
        }

        // ── /resetmessages ────────────────────────────────────────────────────
        if (interaction.commandName === 'resetmessages') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });

            const userIds = [...new Set([...messageCounts.keys(), ...messageDays.keys()])];
            messageCounts.clear();
            messageDays.clear();

            // Zero out Firestore for every known user
            for (let i = 0; i < userIds.length; i += 20) {
                await Promise.allSettled(
                    userIds.slice(i, i + 20).map(uid => {
                        const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/messageCounts/${uid}?key=${FIREBASE_API_KEY}`;
                        return fetch(url, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ fields: { count: { integerValue: '0' }, days: { mapValue: { fields: {} } } } }),
                        });
                    })
                );
            }

            // Re-sync ranks so message-based XP is removed from roles
            let synced = 0;
            try {
                await interaction.guild.members.fetch();
                for (const [, member] of interaction.guild.members.cache) {
                    if (member.user.bot) continue;
                    await assignVoiceRank(member, monthlyActivityScore(member.id)).catch(() => {});
                    synced++;
                }
            } catch (e) {
                console.error('[BeastBot] resetmessages rank sync failed:', e.message);
            }

            await interaction.editReply(
                `✅ Message counts reset to zero for **${userIds.length}** users.\n` +
                `🔄 Re-synced ranks for **${synced}** members.`
            );
            return;
        }

        // ── /setup-thoughts ──────────────────────────────────────────────────
        if (interaction.commandName === 'setup-thoughts') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return;
            }
            try {
                const ch = await client.channels.fetch(THOUGHTS_CHANNEL_ID);
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('thought:open:anon')
                        .setLabel('🎭 Anonymous')
                        .setStyle(ButtonStyle.Danger),
                    new ButtonBuilder()
                        .setCustomId('thought:open:public')
                        .setLabel('📢 Non-Anonymous')
                        .setStyle(ButtonStyle.Success),
                );
                await ch.send({
                    embeds: [{
                        title: '💭 Share Your Thoughts',
                        description: 'Got something on your mind? Share a thought with the community — anonymously or with your name attached.\n\nClick a button below to get started.',
                        color: 0x22c55e,
                        footer: { text: 'You can delete your own thought at any time.' },
                    }],
                    components: [row],
                });
                await interaction.reply({ content: '✅ Thoughts prompt posted.', flags: 64 });
            } catch (e) {
                await interaction.reply({ content: `❌ Failed: ${e.message}`, flags: 64 });
            }
            return;
        }

        // ── /setup-poop ───────────────────────────────────────────────────────
        if (interaction.commandName === 'setup-poop') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return;
            }
            try {
                const ch = await client.channels.fetch(POOP_CHANNEL_ID);
                const container = new ContainerBuilder()
                    .addMediaGalleryComponents(
                        new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://truebeast.io/poop-rating.png')),
                    )
                    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            '⭐️ - You are shitting water.\n⭐️⭐️ - You have bad diarrhea.\n⭐️⭐️⭐️ - Your poop is like...soft icecream...\n⭐️⭐️⭐️⭐️ - Almost perfect poop.\n⭐️⭐️⭐️⭐️⭐️ - Your poop is so perfect that you don\'t even have to wipe your ass.',
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                    .addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder().setCustomId('poop:rate').setLabel('Rate YOUR Poop').setEmoji('💩').setStyle(ButtonStyle.Success),
                        ),
                    );
                await ch.send({ flags: MessageFlags.IsComponentsV2, components: [container] });
                await interaction.reply({ content: '✅ Poop Rating prompt posted.', flags: 64 });
            } catch (e) {
                await interaction.reply({ content: `❌ Failed: ${e.message}`, flags: 64 });
            }
            return;
        }

        // ── /say ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'say') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return;
            }
            const ch = interaction.options.getChannel('channel');
            const msg = interaction.options.getString('message');
            try {
                await ch.send(msg);
                await interaction.reply({ content: `✅ Message sent to <#${ch.id}>.`, flags: 64 });
                // Notify mods with a proper non-ephemeral message
                if (MOD_CHANNEL_ID) {
                    try {
                        const modCh = await client.channels.fetch(MOD_CHANNEL_ID);
                        await modCh.send({ embeds: [{
                            title: '📢 /say Used',
                            fields: [
                                { name: 'Used by', value: `<@${interaction.user.id}> (${interaction.user.tag})`, inline: true },
                                { name: 'Sent to', value: `<#${ch.id}>`, inline: true },
                                { name: 'Message', value: msg.slice(0, 1024) },
                            ],
                            color: 0x5865f2,
                            timestamp: new Date().toISOString(),
                        }]});
                    } catch (_) {}
                }
            } catch (e) {
                await interaction.reply({ content: `❌ Failed to send: ${e.message}`, flags: 64 });
            }
            return;
        }

        // ── /announce-draft ──────────────────────────────────────────────────
        if (interaction.commandName === 'announce-draft') {
            if (!isAnnounceApprover(interaction)) {
                await interaction.reply({ content: '❌ Owner/Mod only.', flags: 64 }); return;
            }
            await interaction.deferReply({ flags: 64 });
            const promptText = interaction.options.getString('prompt');
            const targetChannel = interaction.options.getChannel('channel');
            const id = `ad-manual-${Date.now()}`;
            try {
                const fields = await composeAnnounceDraftFields({ promptText, guild: interaction.guild });
                const now = new Date().toISOString();
                const draft = {
                    id, status: 'awaiting_approval', source: 'manual', sourceDetail: `Requested by ${interaction.user.tag}`,
                    promptText, ...fields, targetChannelId: targetChannel.id, requestedBy: interaction.user.id,
                    historyJson: '[]', createdAt: now, updatedAt: now,
                };
                const messageId = await postAnnounceDraftPreview(draft);
                draft.testingMessageId = messageId;
                await saveAnnounceDraft(id, draft);
                await interaction.editReply({ content: `📋 Draft posted to <#${ANNOUNCE_TESTING_CHANNEL_ID}> for approval.` });
            } catch (e) {
                console.error('[BeastBot] /announce-draft failed:', e.message);
                await interaction.editReply({ content: `❌ Failed to draft: ${e.message}` });
            }
            return;
        }

        // ── /ai-context ──────────────────────────────────────────────────────
        if (interaction.commandName === 'ai-context') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                return interaction.reply({ content: '❌ Owner only.', flags: 64 });
            }
            const sub = interaction.options.getSubcommand();
            await interaction.deferReply({ ephemeral: true });

            const kbUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/knowledgeBase?key=${FIREBASE_API_KEY}&pageSize=50`;

            if (sub === 'list') {
                const res = await fetch(kbUrl);
                if (!res.ok) return interaction.editReply('❌ Failed to fetch knowledge base.');
                const data = await res.json();
                const docs = data.documents || [];
                if (!docs.length) return interaction.editReply('ℹ️ Knowledge base is empty.');
                const lines = docs.map((doc, i) => {
                    const topic   = doc.fields?.topic?.stringValue || '(untitled)';
                    const content = doc.fields?.content?.stringValue || '';
                    return `**${i + 1}.** ${topic}\n↳ ${content.slice(0, 80)}${content.length > 80 ? '…' : ''}`;
                });
                const header = `**Knowledge Base — ${docs.length} entr${docs.length === 1 ? 'y' : 'ies'}:**\n\n`;
                let body = lines.join('\n\n');
                if (header.length + body.length > 1900) body = lines.slice(0, 10).join('\n\n') + `\n\n…and ${docs.length - 10} more`;
                return interaction.editReply(header + body);
            }

            if (sub === 'add') {
                const topic   = interaction.options.getString('topic');
                const content = interaction.options.getString('content');
                const id  = `manual-${Date.now()}`;
                const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/knowledgeBase/${id}?key=${FIREBASE_API_KEY}`;
                const res = await fetch(url, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fields: { topic: { stringValue: topic }, content: { stringValue: content } } }),
                });
                if (!res.ok) return interaction.editReply(`❌ Failed to save: ${res.status}`);
                _knowledgeCache = null;
                return interaction.editReply(`✅ Added **${topic}** to the knowledge base.`);
            }

            if (sub === 'remove') {
                const query = interaction.options.getString('topic').toLowerCase();
                const listRes = await fetch(kbUrl);
                if (!listRes.ok) return interaction.editReply('❌ Failed to fetch knowledge base.');
                const listData = await listRes.json();
                const docs = listData.documents || [];
                const match = docs.find(doc => (doc.fields?.topic?.stringValue || '').toLowerCase().includes(query));
                if (!match) return interaction.editReply(`❌ No entry found matching **${interaction.options.getString('topic')}**.\nUse \`/ai-context list\` to see available topics.`);
                const delRes = await fetch(`https://firestore.googleapis.com/v1/${match.name}?key=${FIREBASE_API_KEY}`, { method: 'DELETE' });
                if (!delRes.ok) return interaction.editReply(`❌ Failed to delete: ${delRes.status}`);
                _knowledgeCache = null;
                return interaction.editReply(`✅ Removed **${match.fields?.topic?.stringValue || query}** from the knowledge base.`);
            }
        }

        // ── /dm ──────────────────────────────────────────────────────────────
        if (interaction.commandName === 'dm') {
            if (!isModerator(interaction)) {
                await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return;
            }
            const target = interaction.options.getUser('user');
            const msg = interaction.options.getString('message');
            try {
                await target.send(msg);
                await interaction.reply({ content: `✅ DM sent to <@${target.id}>. Action logged in <#${LOG_CHANNEL_ID}>.`, flags: 64 });
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.info, user: target,
                    description: `📩 **Bot DM sent** to <@${target.id}>`,
                    fields: [{ name: 'Message', value: msg.slice(0, 1000) }],
                    footerExtra: `Sent by: ${interaction.user.tag || interaction.user.username}`,
                }));
            } catch (e) {
                await interaction.reply({ content: `❌ Could not DM that user — they may have DMs disabled.`, flags: 64 });
            }
            return;
        }

        // ── /ban ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'ban') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const target = interaction.options.getUser('user');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            const delDays = interaction.options.getInteger('delete_days') || 0;
            try {
                const priorHistory = getUserInfractions(target.id); // captured before this ban is added
                await interaction.guild.members.ban(target.id, { reason, deleteMessageSeconds: delDays * 86400 });
                addInfraction(target.id, 'ban', reason, interaction.user.id);
                const nsfwCount = priorHistory.filter(i => i.type === 'nsfw-content').length;
                const historyLine = priorHistory.length
                    ? `\nPrior infractions: **${priorHistory.length}**${nsfwCount ? ` (${nsfwCount} NSFW content deletion${nsfwCount === 1 ? '' : 's'})` : ''} — see \`/infractions\``
                    : '';
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.ban, user: target,
                    description: `🔨 <@${target.id}> **was banned**\nReason: ${reason}${historyLine}`,
                    footerExtra: `Banned by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${target.tag || target.username}** was banned. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /tempban ──────────────────────────────────────────────────────────
        if (interaction.commandName === 'tempban') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const target = interaction.options.getUser('user');
            const durStr = interaction.options.getString('duration');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            const ms = parseDuration(durStr);
            if (!ms) { await interaction.editReply('❌ Invalid duration. Use e.g. `1h`, `2d`, `1w`.'); return; }
            try {
                await interaction.guild.members.ban(target.id, { reason: `Temp ban (${durStr}): ${reason}` });
                const expiresAt = Date.now() + ms;
                tempBans.set(target.id, { guildId: interaction.guild.id, expiresAt, reason });
                await saveTempBans();
                scheduleTempBan(interaction.guild, target.id, expiresAt);
                addInfraction(target.id, 'tempban', `${durStr}: ${reason}`, interaction.user.id);
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.ban, user: target,
                    description: `🔨 <@${target.id}> **was temp-banned** for **${durStr}**\nReason: ${reason}`,
                    footerExtra: `Banned by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${target.tag || target.username}** temp-banned for ${durStr}. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /kick ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'kick') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const member = interaction.options.getMember('user');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            if (!member) { await interaction.editReply('❌ User not found in server.'); return; }
            try {
                await member.kick(reason);
                addInfraction(member.id, 'kick', reason, interaction.user.id);
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.kick, user: member.user,
                    description: `👢 <@${member.id}> **was kicked**\nReason: ${reason}`,
                    footerExtra: `Kicked by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${member.user.tag || member.user.username}** was kicked. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /mute ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'mute') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const member = interaction.options.getMember('user');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            if (!member) { await interaction.editReply('❌ User not found in server.'); return; }
            try {
                await member.timeout(28 * 24 * 60 * 60 * 1000, reason);
                addInfraction(member.id, 'mute', reason, interaction.user.id);
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.mute, user: member.user,
                    description: `🔇 <@${member.id}> **was muted** (28 days)\nReason: ${reason}`,
                    footerExtra: `Muted by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${member.user.tag || member.user.username}** was muted. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /tempmute ─────────────────────────────────────────────────────────
        if (interaction.commandName === 'tempmute') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const member = interaction.options.getMember('user');
            const durStr = interaction.options.getString('duration');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            if (!member) { await interaction.editReply('❌ User not found in server.'); return; }
            const ms = parseDuration(durStr);
            if (!ms) { await interaction.editReply('❌ Invalid duration. Use e.g. `10m`, `2h`, `1d`.'); return; }
            const cappedMs = Math.min(ms, 28 * 24 * 60 * 60 * 1000);
            try {
                await member.timeout(cappedMs, reason);
                addInfraction(member.id, 'tempmute', `${durStr}: ${reason}`, interaction.user.id);
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.mute, user: member.user,
                    description: `🔇 <@${member.id}> **was muted** for **${durStr}**\nReason: ${reason}`,
                    footerExtra: `Muted by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${member.user.tag || member.user.username}** was muted for ${durStr}. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /unmute ───────────────────────────────────────────────────────────
        if (interaction.commandName === 'unmute') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const member = interaction.options.getMember('user');
            if (!member) { await interaction.editReply('❌ User not found in server.'); return; }
            try {
                await member.timeout(null);
                await sendLog(interaction.guild, buildLogEmbed({
                    color: LOG_COLORS.join, user: member.user,
                    description: `🔊 <@${member.id}> **was unmuted**`,
                    footerExtra: `Unmuted by: ${interaction.user.tag || interaction.user.username}`,
                }));
                await interaction.editReply(`✅ **${member.user.tag || member.user.username}** was unmuted. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /unban ────────────────────────────────────────────────────────────
        if (interaction.commandName === 'unban') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const userId = interaction.options.getString('userid');
            const reason = interaction.options.getString('reason') || 'No reason provided';
            try {
                const bannedUser = await client.users.fetch(userId).catch(() => null);
                await interaction.guild.bans.remove(userId, reason);
                tempBans.delete(userId);
                await saveTempBans();
                await sendLog(interaction.guild, {
                    color: LOG_COLORS.join,
                    description: `✅ User **${bannedUser?.tag || bannedUser?.username || userId}** was unbanned`,
                    thumbnail: bannedUser ? { url: bannedUser.displayAvatarURL({ size: 128, extension: 'png' }) } : undefined,
                    timestamp: new Date().toISOString(),
                    footer: { text: `ID: ${userId} • Unbanned by: ${interaction.user.tag || interaction.user.username}` },
                });
                await interaction.editReply(`✅ User **${bannedUser?.tag || bannedUser?.username || userId}** was unbanned. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /warn ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'warn') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const target = interaction.options.getUser('user');
            const reason = interaction.options.getString('reason');
            addInfraction(target.id, 'warn', reason, interaction.user.id);
            try { await target.send(`⚠️ You have received a warning in **${interaction.guild.name}**:\n> ${reason}`); } catch (_) {}
            await sendLog(interaction.guild, buildLogEmbed({
                color: LOG_COLORS.warn, user: target,
                description: `⚠️ <@${target.id}> **was warned**\nReason: ${reason}`,
                footerExtra: `Warned by: ${interaction.user.tag || interaction.user.username}`,
            }));
            await interaction.editReply(`✅ **${target.tag || target.username}** was warned. Action logged in <#${LOG_CHANNEL_ID}>.`);
            return;
        }

        // ── /infractions ──────────────────────────────────────────────────────
        if (interaction.commandName === 'infractions') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            const target = interaction.options.getUser('user');
            const list = getUserInfractions(target.id);
            if (list.length === 0) {
                await interaction.reply({ content: `✅ **${target.tag || target.username}** has no infractions.`, flags: 64 }); return;
            }
            const fields = list.slice(-10).map((inf, i) => ({
                name: `#${i + 1} — ${inf.type.toUpperCase()}`,
                value: `Reason: ${inf.reason}\nBy: <@${inf.modId}> • <t:${Math.floor(inf.timestamp / 1000)}:D>`,
            }));
            await interaction.reply({ embeds: [{
                color: LOG_COLORS.warn,
                author: { name: target.username || target.tag, icon_url: target.displayAvatarURL?.({ size: 64, extension: 'png' }) },
                title: `Infractions — ${list.length} total`,
                fields,
                timestamp: new Date().toISOString(),
                footer: { text: `ID: ${target.id}` },
            }], flags: 64 });
            return;
        }

        // ── /clear-all-infractions ────────────────────────────────────────────
        if (interaction.commandName === 'clear-all-infractions') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            await clearAllInfractions();
            await interaction.editReply('✅ All infractions cleared.');
            return;
        }

        // ── /security ────────────────────────────────────────────────────────
        if (interaction.commandName === 'security') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            const group = interaction.options.getSubcommandGroup(false);
            const sub   = interaction.options.getSubcommand();

            if (group === 'config') {
                await interaction.deferReply({ flags: 64 });
                if (sub === 'media-channel' || sub === 'lockdown-channel') {
                    const action  = interaction.options.getString('action');
                    const channel = interaction.options.getChannel('channel');
                    const list    = sub === 'media-channel' ? 'mediaChannelIds' : 'lockdownChannelIds';
                    if (action === 'add') {
                        if (!securityConfig[list].includes(channel.id)) securityConfig[list].push(channel.id);
                    } else {
                        securityConfig[list] = securityConfig[list].filter(id => id !== channel.id);
                    }
                    await saveSecurityConfig();
                    const note = sub === 'media-channel'
                        ? `\n\n⚠️ This only tracks the list — remember to also grant \`Attach Files\`/\`Embed Links\` to \`🔓 Verified\` on that channel's permission overwrites in Discord.`
                        : '';
                    await interaction.editReply(`✅ ${action === 'add' ? 'Added' : 'Removed'} <#${channel.id}> ${action === 'add' ? 'to' : 'from'} the ${sub === 'media-channel' ? 'designated media channels' : 'default lockdown channels'} list.${note}`);
                    return;
                }
                if (sub === 'threshold') {
                    const type  = interaction.options.getString('type');
                    const value = interaction.options.getInteger('value');
                    if (type === 'xp')    securityConfig.xpThreshold = value;
                    if (type === 'hours') securityConfig.minHours    = value;
                    if (type === 'days')  securityConfig.minDays     = value;
                    if (type === 'nsfw') {
                        if (value < 0 || value > 100) { await interaction.editReply('❌ NSFW sensitivity must be 0-100.'); return; }
                        securityConfig.nsfwThreshold = value / 100;
                    }
                    if (type === 'nsfw-quarantine-after') securityConfig.nsfwQuarantineAfter = Math.max(1, value);
                    await saveSecurityConfig();
                    await interaction.editReply(`✅ Updated **${type}** threshold to **${value}**.`);
                    return;
                }
                if (sub === 'nsfw-domain') {
                    const action = interaction.options.getString('action');
                    const domain = interaction.options.getString('domain').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
                    if (!securityConfig.nsfwExtraBlockedDomains) securityConfig.nsfwExtraBlockedDomains = [];
                    if (action === 'add') {
                        if (!securityConfig.nsfwExtraBlockedDomains.includes(domain)) securityConfig.nsfwExtraBlockedDomains.push(domain);
                    } else {
                        securityConfig.nsfwExtraBlockedDomains = securityConfig.nsfwExtraBlockedDomains.filter(d => d !== domain);
                    }
                    await saveSecurityConfig();
                    await interaction.editReply(`✅ ${action === 'add' ? 'Added' : 'Removed'} \`${domain}\` ${action === 'add' ? 'to' : 'from'} the blocked-domain list.`);
                    return;
                }
                if (sub === 'show') {
                    await interaction.editReply({ embeds: [{
                        color: 0x3b82f6,
                        title: 'Security config',
                        fields: [
                            { name: 'XP threshold', value: String(securityConfig.xpThreshold), inline: true },
                            { name: 'Min hours in server', value: String(securityConfig.minHours), inline: true },
                            { name: 'Min distinct active days', value: String(securityConfig.minDays), inline: true },
                            { name: 'Media channels', value: securityConfig.mediaChannelIds.length ? securityConfig.mediaChannelIds.map(id => `<#${id}>`).join(', ') : '*none set*' },
                            { name: 'Lockdown channels (default)', value: securityConfig.lockdownChannelIds.length ? securityConfig.lockdownChannelIds.map(id => `<#${id}>`).join(', ') : '*none set*' },
                            { name: 'Flood trigger', value: `${securityConfig.floodMsgCount} msgs / ${Math.round(securityConfig.floodWindowMs / 1000)}s`, inline: true },
                            { name: 'Duplicate-spam trigger', value: `${securityConfig.dupMsgCount} msgs / ${securityConfig.dupChannelCount}+ channels / ${Math.round(securityConfig.dupWindowMs / 1000)}s`, inline: true },
                            { name: 'AutoMod trigger', value: 'Quarantine on first hit', inline: true },
                            { name: 'Join-surge trigger', value: `${securityConfig.joinSurgeCount} joins / ${Math.round(securityConfig.joinSurgeWindowMs / 1000)}s`, inline: true },
                            { name: 'Default restrict duration', value: formatDuration(securityConfig.restrictDurationMs), inline: true },
                            { name: 'NSFW detection', value: `${nsfwModel ? '🟢 model loaded' : '🔴 not loaded'} — ${(securityConfig.nsfwThreshold * 100).toFixed(0)}% sensitivity, timeout ${formatDuration(securityConfig.nsfwTimeoutMs)}, quarantine after ${securityConfig.nsfwQuarantineAfter} in ${Math.round(securityConfig.nsfwWindowMs / 86400000)}d` },
                            { name: 'Blocked adult domains', value: `${NSFW_DOMAIN_BLOCKLIST.length} built-in${securityConfig.nsfwExtraBlockedDomains?.length ? ` + ${securityConfig.nsfwExtraBlockedDomains.length} added: ${securityConfig.nsfwExtraBlockedDomains.map(d => `\`${d}\``).join(', ')}` : ''}` },
                        ],
                    }] });
                    return;
                }
                return;
            }

            if (sub === 'restrict') {
                await interaction.deferReply();
                const member = interaction.options.getMember('member');
                const reason = interaction.options.getString('reason');
                const durStr = interaction.options.getString('duration');
                if (!member) { await interaction.editReply('❌ User not found in server.'); return; }
                const durationMs = durStr ? parseDuration(durStr) : securityConfig.restrictDurationMs;
                if (durStr && !durationMs) { await interaction.editReply('❌ Invalid duration. Use e.g. `10m`, `1h`, `1d`.'); return; }
                try {
                    const caseObj = await applySecurityRestriction(member, reason, { durationMs, triggerSource: 'manual', modId: interaction.user.id });
                    await interaction.editReply(`✅ **${member.user.tag || member.user.username}** was restricted for ${formatDuration(durationMs)}. Case \`${caseObj.id}\`${MOD_CHANNEL_ID ? ` opened in <#${MOD_CHANNEL_ID}>` : ''}.`);
                } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
                return;
            }

            if (sub === 'release') {
                await interaction.deferReply();
                const target  = interaction.options.getUser('member');
                const reason  = interaction.options.getString('reason') || 'Reviewed by staff';
                try {
                    const caseObj = await releaseSecurityRestriction(interaction.guild, target.id, reason, interaction.user.id);
                    if (!caseObj) { await interaction.editReply(`⚠️ **${target.tag || target.username}** has no open security restriction.`); return; }
                    await interaction.editReply(`✅ **${target.tag || target.username}** was released. Case \`${caseObj.id}\` closed.`);
                } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
                return;
            }

            if (sub === 'lockdown') {
                await interaction.deferReply();
                const reason   = interaction.options.getString('reason');
                const explicit = [1, 2, 3].map(n => interaction.options.getChannel(`channel${n}`)).filter(Boolean).map(c => c.id);
                const targets  = explicit.length ? explicit : securityConfig.lockdownChannelIds;
                if (targets.length === 0) { await interaction.editReply('❌ No channels specified and no default lockdown channels configured — use `/security config lockdown-channel add` first, or pass channels directly.'); return; }
                try {
                    const applied = await applyLockdown(interaction.guild, targets, reason, interaction.user.id);
                    await sendLog(interaction.guild, buildLogEmbed({
                        color: 0xFF0000, user: interaction.user,
                        description: `🔒 **Lockdown started** by <@${interaction.user.id}> on ${applied.map(id => `<#${id}>`).join(', ')}\nReason: ${reason}`,
                    })).catch(() => {});
                    await interaction.editReply(`✅ Locked down ${applied.map(id => `<#${id}>`).join(', ') || '(none — check channel permissions)'}. Run \`/security restore\` once the incident is resolved.`);
                } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
                return;
            }

            if (sub === 'restore') {
                await interaction.deferReply();
                if (!lockdownState.active) { await interaction.editReply('⚠️ No active lockdown to restore.'); return; }
                try {
                    const restored = await restoreLockdown(interaction.guild);
                    await sendLog(interaction.guild, buildLogEmbed({
                        color: 0x00CC44, user: interaction.user,
                        description: `🔓 **Lockdown restored** by <@${interaction.user.id}> on ${restored.map(id => `<#${id}>`).join(', ')}`,
                    })).catch(() => {});
                    await interaction.editReply(`✅ Restored permissions on ${restored.map(id => `<#${id}>`).join(', ') || '(none)'}.`);
                } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
                return;
            }
            return;
        }

        // ── /report ──────────────────────────────────────────────────────────
        if (interaction.commandName === 'report') {
            const target      = interaction.options.getUser('member');
            const category    = interaction.options.getString('category');
            const explanation = interaction.options.getString('explanation');
            const messageLink = interaction.options.getString('message_link') || null;
            await interaction.deferReply({ flags: 64 });
            await submitReport({
                interaction, reporterId: interaction.user.id, targetId: target.id,
                targetTag: target.tag || target.username,
                category, explanation, messageLink,
            });
            return;
        }

        // ── /privacy-tips ────────────────────────────────────────────────────
        if (interaction.commandName === 'privacy-tips') {
            await interaction.reply({
                embeds: [{
                    color: 0x3b82f6,
                    title: '🔒 Controlling who can DM you here',
                    description:
                        `Discord lets you block **direct messages from other members of this server** while still allowing messages from friends.\n\n` +
                        `**Desktop/web:** right-click the server icon → **Privacy Settings** → turn off **"Allow direct messages from server members"**.\n` +
                        `**Mobile:** tap the server icon → the settings/shield icon → **Privacy Settings** → same toggle.\n\n` +
                        `This is a setting only you control — the bot can't see or change it for you, and it can't read DMs between other members.\n\n` +
                        `If someone DMs you something unwanted: **block them**, use Discord's own **Report** action on the DM, and feel free to also run \`/report\` here so staff are aware.`,
                }],
            });
            return;
        }

        // ── /clear ────────────────────────────────────────────────────────────
        if (interaction.commandName === 'clear') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const amount = interaction.options.getInteger('amount');
            const ch = interaction.options.getChannel('channel') || interaction.channel;
            try {
                const msgs = await ch.messages.fetch({ limit: amount });
                const deleted = await ch.bulkDelete(msgs, true);
                await sendLog(interaction.guild, {
                    color: LOG_COLORS.delete,
                    description: `🗑️ **${deleted.size}** messages cleared in <#${ch.id}>`,
                    timestamp: new Date().toISOString(),
                    footer: { text: `Cleared by: ${interaction.user.tag || interaction.user.username}` },
                });
                await interaction.editReply(`✅ Deleted **${deleted.size}** messages. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /purge-app ────────────────────────────────────────────────────────
        if (interaction.commandName === 'purge-app') {
            if (interaction.user.id !== OWNER_DISCORD_ID) { await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return; }
            const appId = interaction.options.getString('app_id')?.trim() || null;
            const appName = interaction.options.getString('name')?.trim().toLowerCase() || null;
            if (!appId && !appName) { await interaction.reply({ content: '❌ Provide either `app_id` or `name`.', flags: 64 }); return; }
            await interaction.deferReply({ flags: 64 });
            const matchMsg = appId
                ? (m) => m.author.id === appId
                : (m) => m.author.username.toLowerCase() === appName;
            const label = appId ? `\`${appId}\`` : `"${appName}"`;
            const textChannels = interaction.guild.channels.cache.filter(c => c.isTextBased() && c.viewable && c.permissionsFor(interaction.guild.members.me).has('ManageMessages'));
            let totalDeleted = 0;
            let channelCount = 0;
            for (const [, ch] of textChannels) {
                try {
                    let lastId;
                    let channelDeleted = 0;
                    // Fetch up to 500 messages per channel (Discord bulk delete limit: messages < 14 days old)
                    for (let i = 0; i < 5; i++) {
                        const opts = { limit: 100 };
                        if (lastId) opts.before = lastId;
                        const msgs = await ch.messages.fetch(opts);
                        if (!msgs.size) break;
                        lastId = msgs.last().id;
                        const toDelete = msgs.filter(matchMsg);
                        if (toDelete.size === 0) { if (msgs.size < 100) break; continue; }
                        if (toDelete.size === 1) {
                            await toDelete.first().delete().catch(() => {});
                            channelDeleted++;
                        } else {
                            const bulk = await ch.bulkDelete(toDelete, true).catch(() => null);
                            channelDeleted += bulk ? bulk.size : 0;
                        }
                        if (msgs.size < 100) break;
                    }
                    if (channelDeleted > 0) { totalDeleted += channelDeleted; channelCount++; }
                } catch (_) {}
            }
            await sendLog(interaction.guild, {
                color: LOG_COLORS.delete,
                description: `🧹 **Purge App** — deleted **${totalDeleted}** messages from ${label} across **${channelCount}** channel(s)`,
                timestamp: new Date().toISOString(),
                footer: { text: `By: ${interaction.user.tag || interaction.user.username}` },
            });
            await interaction.editReply(`✅ Deleted **${totalDeleted}** message(s) from ${label} across **${channelCount}** channel(s). Logged in <#${LOG_CHANNEL_ID}>.`);
            return;
        }

        // ── /kick-app ─────────────────────────────────────────────────────────
        if (interaction.commandName === 'kick-app') {
            if (interaction.user.id !== OWNER_DISCORD_ID) { await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return; }
            const appId = interaction.options.getString('app_id').trim();
            await interaction.deferReply({ flags: 64 });
            try {
                const member = await interaction.guild.members.fetch(appId).catch(() => null);
                if (!member) { await interaction.editReply(`❌ No member/bot found with ID \`${appId}\`. Make sure you're using their User ID.`); return; }
                const appName = member.user.username;
                await member.kick('Removed by server owner via /kick-app');
                await sendLog(interaction.guild, {
                    color: LOG_COLORS.kick,
                    description: `🚫 **App kicked** — **${appName}** (\`${appId}\`) removed from the server`,
                    timestamp: new Date().toISOString(),
                    footer: { text: `By: ${interaction.user.tag || interaction.user.username}` },
                });
                await interaction.editReply(`✅ **${appName}** (\`${appId}\`) has been kicked from the server. Logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed to kick app: ${e.message}`); }
            return;
        }

        // ── /slowmode ─────────────────────────────────────────────────────────
        if (interaction.commandName === 'slowmode') {
            if (!isModerator(interaction)) { await interaction.reply({ content: '❌ Mods only.', flags: 64 }); return; }
            await interaction.deferReply();
            const seconds = interaction.options.getInteger('seconds');
            const ch = interaction.options.getChannel('channel') || interaction.channel;
            try {
                await ch.setRateLimitPerUser(seconds);
                const msg = seconds === 0 ? 'Slowmode disabled' : `Slowmode set to ${seconds}s`;
                await sendLog(interaction.guild, {
                    color: LOG_COLORS.info,
                    description: `⏱️ **${msg}** in <#${ch.id}>`,
                    timestamp: new Date().toISOString(),
                    footer: { text: `Set by: ${interaction.user.tag || interaction.user.username}` },
                });
                await interaction.editReply(`✅ ${msg} in <#${ch.id}>. Action logged in <#${LOG_CHANNEL_ID}>.`);
            } catch (e) { await interaction.editReply(`❌ Failed: ${e.message}`); }
            return;
        }

        // ── /user-info ────────────────────────────────────────────────────────
        if (interaction.commandName === 'user-info') {
            const target = interaction.options.getUser('user') || interaction.user;
            const member = interaction.guild.members.cache.get(target.id);
            const avatarUrl = target.displayAvatarURL({ size: 256, extension: 'png' });
            const roles = member?.roles?.cache?.filter(r => r.name !== '@everyone').map(r => `<@&${r.id}>`).join(', ') || 'None';
            const openCaseId = restrictedMembers.get(target.id);
            const securityField = member
                ? (openCaseId
                    ? `🔒 Restricted (case \`${openCaseId}\`)`
                    : `${hasMediaUnlock(member) ? '🔓 Verified' : '🔐 Not yet unlocked'}`)
                : 'Not in server';
            await interaction.reply({ embeds: [{
                color: LOG_COLORS.info,
                author: { name: target.username || target.tag, icon_url: avatarUrl },
                thumbnail: { url: avatarUrl },
                fields: [
                    { name: 'Username', value: target.tag || target.username, inline: true },
                    { name: 'User ID', value: target.id, inline: true },
                    { name: 'Account Created', value: `<t:${Math.floor(target.createdTimestamp / 1000)}:D>`, inline: true },
                    { name: 'Joined Server', value: member ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : 'Not in server', inline: true },
                    { name: 'Nickname', value: member?.nickname || 'None', inline: true },
                    { name: 'Bot', value: target.bot ? 'Yes' : 'No', inline: true },
                    { name: 'Security status', value: securityField, inline: true },
                    { name: 'Roles', value: roles.slice(0, 1024) || 'None' },
                ],
                timestamp: new Date().toISOString(),
                footer: { text: `ID: ${target.id}` },
            }], flags: 64 });
            return;
        }

        // ── /role-info ────────────────────────────────────────────────────────
        if (interaction.commandName === 'role-info') {
            const role = interaction.options.getRole('role');
            const memberCount = interaction.guild.members.cache.filter(m => m.roles.cache.has(role.id)).size;
            await interaction.reply({ embeds: [{
                color: role.color || 0x5865f2,
                title: `Role: ${role.name}`,
                fields: [
                    { name: 'Role ID', value: role.id, inline: true },
                    { name: 'Color', value: role.hexColor, inline: true },
                    { name: 'Members', value: String(memberCount), inline: true },
                    { name: 'Hoisted', value: role.hoist ? 'Yes' : 'No', inline: true },
                    { name: 'Mentionable', value: role.mentionable ? 'Yes' : 'No', inline: true },
                    { name: 'Position', value: String(role.position), inline: true },
                    { name: 'Created', value: `<t:${Math.floor(role.createdTimestamp / 1000)}:D>`, inline: true },
                ],
                timestamp: new Date().toISOString(),
                footer: { text: `ID: ${role.id}` },
            }] });
            return;
        }

        // ── /role-panel ───────────────────────────────────────────────────────
        if (interaction.commandName === 'role-panel') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Owner only.', flags: 64 }); return;
            }
            const sub = interaction.options.getSubcommand();
            if (sub === 'create') {
                await interaction.deferReply({ flags: 64 });
                try {
                    const title       = interaction.options.getString('title');
                    const description = interaction.options.getString('description');
                    const buttons = [];
                    for (let i = 1; i <= 5; i++) {
                        const role  = interaction.options.getRole(`role${i}`);
                        const label = interaction.options.getString(`label${i}`);
                        const emoji = interaction.options.getString(`emoji${i}`);
                        if (!role || !label || !emoji) continue;
                        buttons.push({ roleId: role.id, roleName: role.name, label, emoji });
                    }
                    if (buttons.length === 0) {
                        await interaction.editReply({ content: '❌ Provide at least one complete button (role + label + emoji).' }); return;
                    }
                    const panelId = `rr-${Date.now()}`;
                    const ch   = await client.channels.fetch(REACTION_ROLES_CHANNEL_ID);
                    const sent = await ch.send({
                        embeds: [{ color: 0x5865f2, title, description, footer: { text: 'Click a button to add or remove that role' } }],
                        components: buildRolePanelComponents(panelId, buttons),
                    });
                    reactionRoles.set(panelId, { panelId, messageId: sent.id, title, description, buttons });
                    saveDiscordBackup().catch(() => {});
                    await interaction.editReply({ content: `✅ Role panel posted in <#${REACTION_ROLES_CHANNEL_ID}>!` });
                } catch (e) {
                    console.error('[BeastBot] /role-panel create error:', e);
                    await interaction.editReply({ content: `❌ Failed: ${e.message}` }).catch(() => {});
                }
            }
            return;
        }

        // ── /server-info ──────────────────────────────────────────────────────
        if (interaction.commandName === 'server-info') {
            const guild = interaction.guild;
            const owner = await guild.fetchOwner().catch(() => null);
            await interaction.reply({ embeds: [{
                color: LOG_COLORS.info,
                author: { name: guild.name, icon_url: guild.iconURL({ size: 128 }) || undefined },
                thumbnail: guild.iconURL({ size: 256 }) ? { url: guild.iconURL({ size: 256 }) } : undefined,
                fields: [
                    { name: 'Owner', value: owner ? `<@${owner.id}>` : 'Unknown', inline: true },
                    { name: 'Members', value: String(guild.memberCount), inline: true },
                    { name: 'Channels', value: String(guild.channels.cache.size), inline: true },
                    { name: 'Roles', value: String(guild.roles.cache.size), inline: true },
                    { name: 'Boosts', value: String(guild.premiumSubscriptionCount || 0), inline: true },
                    { name: 'Boost Tier', value: `Level ${guild.premiumTier}`, inline: true },
                    { name: 'Created', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
                    { name: 'Server ID', value: guild.id, inline: true },
                ],
                timestamp: new Date().toISOString(),
            }] });
            return;
        }

        if (interaction.commandName === 'widget-refresh') {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: 'Only the server owner can use this.', ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            await pushDiscordWidget();
            await interaction.editReply('Widget stats refreshed.');
            return;
        }

        if (interaction.commandName === 'vcreq') {
            const target = interaction.options.getUser('user');
            await cvcSendJoinRequest(interaction.guild, interaction.member, target.id, async (payload) => {
                await interaction.reply(payload);
                return interaction.fetchReply();
            });
            return;
        }

        if (interaction.commandName === 'party') {
            const raw = interaction.options.getString('message')?.trim();
            let target = null;
            if (raw) {
                // Accept a full message link (…/channels/guild/channel/message) or a bare ID in this channel
                const link = raw.match(/channels\/\d+\/(\d+)\/(\d+)/);
                const chId = link ? link[1] : interaction.channelId;
                const msgId = link ? link[2] : raw.match(/^\d{17,20}$/)?.[0];
                const ch = msgId ? await client.channels.fetch(chId).catch(() => null) : null;
                // Only this server, and only channels the user can actually see
                const canView = ch?.guildId === interaction.guildId && ch.permissionsFor?.(interaction.user)?.has(PermissionFlagsBits.ViewChannel);
                target = canView && ch.messages ? await ch.messages.fetch(msgId).catch(() => null) : null;
            } else {
                target = (await interaction.channel?.messages.fetch({ limit: 1 }).catch(() => null))?.first() ?? null;
            }
            if (!target) {
                await interaction.reply({ content: "❌ Couldn't find that message.", flags: MessageFlags.Ephemeral });
                return;
            }
            await interaction.reply({ content: '🥳 Party time!', flags: MessageFlags.Ephemeral });
            await partyReact(target);
            return;
        }

        if (interaction.commandName === 'bump-leaderboard') {
            const weekKey = getISOWeekKey();
            const entries = [];
            for (const [uid, data] of bumpCounts) {
                const count = data.weeks[weekKey] || 0;
                if (count > 0) entries.push({ uid, count });
            }
            entries.sort((a, b) => b.count - a.count);

            if (entries.length === 0) {
                await interaction.reply({ content: '📋 No bumps recorded yet this week. Be the first — run `/bump`!', ephemeral: true });
                return;
            }

            const medals  = ['🥇', '🥈', '🥉'];
            const lines   = entries.slice(0, 10).map(({ uid, count }, i) => {
                const prefix = medals[i] || `**${i + 1}.**`;
                return `${prefix} <@${uid}> — **${count}** bump${count === 1 ? '' : 's'}`;
            });
            const monday   = weekKeyToMonday(weekKey);
            const sunday   = monday ? new Date(monday.getTime() + 6 * 86400000) : null;
            const rangeLabel = monday && sunday
                ? `${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${sunday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                : weekKey;
            const kingLine = bumpKingUserId ? `👑 Current king: <@${bumpKingUserId}>\n\n` : '';

            await interaction.reply({
                embeds: [{
                    color: 0x5865f2,
                    title: '🏆 Bump Leaderboard — This Week',
                    description: `${kingLine}${lines.join('\n')}`,
                    footer: { text: `Week: ${rangeLabel} · Resets Monday midnight UTC` },
                    timestamp: new Date().toISOString(),
                }],
            });
            return;
        }

        // ── /unscramble-leaderboard ───────────────────────────────────────────
        if (interaction.commandName === 'unscramble-leaderboard') {
            const payload = buildUnscrambleLbPayload('week');
            const msg = await interaction.reply({ ...payload, fetchReply: true });
            unscrambleLbOwners.set(msg.id, interaction.user.id);
            return;
        }

        // ── /unscramble-duel ─────────────────────────────────────────────────
        if (interaction.commandName === 'unscramble-duel') {
            if (interaction.channel.id !== UNSCRAMBLE_CHANNEL_ID) {
                await interaction.reply({ content: `❌ Use this command in <#${UNSCRAMBLE_CHANNEL_ID}>.`, ephemeral: true });
                return;
            }
            const opponent = interaction.options.getUser('opponent');
            const target   = interaction.options.getInteger('words') ?? 5;

            if (opponent.id === interaction.user.id) {
                await interaction.reply({ content: '❌ You can\'t challenge yourself!', ephemeral: true });
                return;
            }
            if (opponent.bot) {
                await interaction.reply({ content: '❌ You can\'t challenge a bot!', ephemeral: true });
                return;
            }

            const alreadyInDuel = [...unscrambleDuels.values()].find(d =>
                (d.challengerId === interaction.user.id || d.opponentId === interaction.user.id ||
                 d.challengerId === opponent.id         || d.opponentId === opponent.id) &&
                d.status !== 'done'
            );
            if (alreadyInDuel) {
                await interaction.reply({ content: '❌ One of you is already in a duel!', ephemeral: true });
                return;
            }

            const duelId = genDuelId();
            const duel = {
                id: duelId,
                challengerId: interaction.user.id,
                opponentId: opponent.id,
                target,
                challengerSolves: 0,
                opponentSolves: 0,
                roundNumber: 0,
                threadId: null,
                currentWord: null,
                currentScrambled: null,
                status: 'pending',
                wordTimer: null,
            };
            unscrambleDuels.set(duelId, duel);

            await interaction.reply({
                content: `<@${opponent.id}>`,
                embeds: [{
                    color: 0xff9900,
                    title: '⚔️ Unscramble Duel Challenge!',
                    description: `<@${interaction.user.id}> is challenging <@${opponent.id}> to a **1v1 Unscramble Duel**!\n\n🎯 **First to ${target} words wins!**\n\n<@${opponent.id}>, do you accept?`,
                    footer: { text: 'Challenge expires in 2 minutes' },
                    timestamp: new Date().toISOString(),
                }],
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`duel:accept:${duelId}`).setLabel('✅ Accept').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId(`duel:decline:${duelId}`).setLabel('❌ Decline').setStyle(ButtonStyle.Danger),
                )],
            });

            setTimeout(async () => {
                if (duel.status !== 'pending') return;
                duel.status = 'done';
                unscrambleDuels.delete(duelId);
                await interaction.editReply({
                    embeds: [{ color: 0x888888, description: `⏱️ The duel challenge from <@${duel.challengerId}> to <@${duel.opponentId}> expired (no response).` }],
                    components: [],
                }).catch(() => {});
            }, 2 * 60 * 1000);
            return;
        }

        // ── /vip ─────────────────────────────────────────────────────────────
        if (interaction.commandName === 'vip') {
            const member   = interaction.member;
            const embed    = getVipStatusEmbed(member);
            const maxTier  = Math.max(
                member.premiumSinceTimestamp ? 1 : 0,
                getMemberTwitchTier(member),
                getMemberYoutubeTier(member),
            );
            const perkRows = buildVipPerkPanel(maxTier, member?.roles?.cache);
            await interaction.reply({ embeds: [embed], components: perkRows, ephemeral: true });
            return;
        }

    }

    // ── Introduction modal submit ─────────────────────────────────────────────
    // ── Thought edit modal submit ─────────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId.startsWith('thought:edit_modal:')) {
        const parts    = interaction.customId.split(':');
        const msgId    = parts[2];
        const isAnon   = parts[3] === 'anon';
        const newText  = interaction.fields.getTextInputValue('thought_text');
        const linkUrl  = interaction.fields.getTextInputValue('thought_link_url').trim();
        const linkLabel = interaction.fields.getTextInputValue('thought_link_label').trim();
        const imageUrl = interaction.fields.getTextInputValue('thought_image_url').trim();
        const user     = interaction.user;
        const member   = interaction.member;
        const display  = member?.displayName || user.username;

        if (linkUrl) {
            const threats = await checkLinkSafety(linkUrl);
            if (threats) {
                await notifyModsUnsafeLink(interaction, linkUrl, threats);
                await interaction.reply({
                    content: '🚫 **Your edit was not saved.** The link you included was flagged as unsafe by Google Safe Browsing. Mods have been notified and will review it.',
                    ephemeral: true,
                });
                return;
            }
        }

        try {
            const thoughtChannel = await client.channels.fetch(THOUGHTS_CHANNEL_ID);
            const msg = await thoughtChannel.messages.fetch(msgId);
            const editEmbed = {
                description: `💭 **${isAnon ? 'Anonymous User' : display}**\n${newText}`,
                color: isAnon ? 0xf59e0b : 0x22c55e,
            };
            if (imageUrl) editEmbed.image = { url: imageUrl };
            const editActionRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('thought:open:anon').setLabel('🎭 Anonymous').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId('thought:open:public').setLabel('📢 Non-Anonymous').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('thought:thread').setLabel('💬 Discuss').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId(`thought:edit:${user.id}`).setLabel('✏️ Edit').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId(`thought:delete:${user.id}`).setLabel('🗑️ Delete').setStyle(ButtonStyle.Secondary),
            );
            const editComponents = [];
            if (linkUrl) editComponents.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setLabel(linkLabel || '🔗 Link').setURL(linkUrl).setStyle(ButtonStyle.Link),
            ));
            editComponents.push(editActionRow);
            await msg.edit({
                embeds: [editEmbed],
                components: editComponents,
            });
            // Log the edit
            try {
                const logCh = await client.channels.fetch(LOG_CHANNEL_ID);
                await logCh.send({ embeds: [{
                    title: '✏️ Thought Edited',
                    fields: [
                        { name: 'User', value: `<@${user.id}> (${user.tag})`, inline: true },
                        { name: 'Posted as', value: isAnon ? 'Anonymous' : 'Public', inline: true },
                        { name: 'New text', value: newText.slice(0, 1024) },
                    ],
                    color: 0xf59e0b,
                    timestamp: new Date().toISOString(),
                }]});
            } catch (_) {}
            await interaction.reply({ content: '✅ Your thought has been updated.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        } catch (e) {
            console.error('[BeastBot] Failed to edit thought:', e.message);
            await interaction.reply({ content: '❌ Could not edit that thought. It may have been deleted.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    // ── Thought modal submit ──────────────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId.startsWith('thought:modal:')) {
        const isAnon   = interaction.customId === 'thought:modal:anon';
        const text     = interaction.fields.getTextInputValue('thought_text');
        const linkUrl  = interaction.fields.getTextInputValue('thought_link_url').trim();
        const linkLabel = interaction.fields.getTextInputValue('thought_link_label').trim();
        const imageUrl  = interaction.fields.getTextInputValue('thought_image_url').trim();
        const user     = interaction.user;
        const member   = interaction.member;
        const display  = member?.displayName || user.username;

        if (linkUrl) {
            const threats = await checkLinkSafety(linkUrl);
            if (threats) {
                await notifyModsUnsafeLink(interaction, linkUrl, threats);
                await interaction.reply({
                    content: '🚫 **Your thought was not posted.** The link you included was flagged as unsafe by Google Safe Browsing. Mods have been notified and will review it.',
                    ephemeral: true,
                });
                return;
            }
        }

        try {
            const thoughtChannel = await client.channels.fetch(THOUGHTS_CHANNEL_ID);
            const actionRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('thought:open:anon').setLabel('🎭 Anonymous').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId('thought:open:public').setLabel('📢 Non-Anonymous').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('thought:thread').setLabel('💬 Discuss').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId(`thought:edit:${user.id}`).setLabel('✏️ Edit').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId(`thought:delete:${user.id}`).setLabel('🗑️ Delete').setStyle(ButtonStyle.Secondary),
            );

            const newEmbed = {
                description: `💭 **${isAnon ? 'Anonymous User' : display}**\n${text}`,
                color: isAnon ? 0xf59e0b : 0x22c55e,
            };
            if (imageUrl) newEmbed.image = { url: imageUrl };
            const components = [];
            if (linkUrl) components.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setLabel(linkLabel || '🔗 Link').setURL(linkUrl).setStyle(ButtonStyle.Link),
            ));
            components.push(actionRow);
            await thoughtChannel.send({ embeds: [newEmbed], components });

            // Log to #logs — always shows who submitted regardless of anonymity
            try {
                const logCh = await client.channels.fetch(LOG_CHANNEL_ID);
                await logCh.send({ embeds: [{
                    title: '💭 Thought Submitted',
                    fields: [
                        { name: 'User', value: `<@${user.id}> (${user.tag})`, inline: true },
                        { name: 'Posted as', value: isAnon ? 'Anonymous' : 'Public', inline: true },
                        { name: 'Thought', value: text.slice(0, 1024) },
                    ],
                    color: isAnon ? 0xf59e0b : 0x22c55e,
                    timestamp: new Date().toISOString(),
                }]});
            } catch (_) {}

            await interaction.reply({ content: `✅ Your thought has been posted${isAnon ? ' anonymously' : ''}!`, ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            console.log(`[BeastBot] 💭 Thought posted by ${user.tag} (${isAnon ? 'anonymous' : 'public'})`);
        } catch (e) {
            console.error('[BeastBot] Failed to post thought:', e.message);
            await interaction.reply({ content: '❌ Something went wrong posting your thought. Try again.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    // ── Poop rating modal submit ──────────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId === 'poop:modal') {
        const ratingRaw = interaction.fields.getTextInputValue('poop_rating').trim();
        const details   = interaction.fields.getTextInputValue('poop_details').trim();
        const user      = interaction.user;
        const member    = interaction.member;
        const display   = member?.displayName || user.username;

        const rating = parseInt(ratingRaw, 10);
        if (isNaN(rating) || rating < 1 || rating > 5) {
            await interaction.reply({ content: '❌ Rating must be a number from 1 to 5.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }

        const stars = '⭐️'.repeat(rating) + '☆'.repeat(5 - rating);

        try {
            const poopChannel = await client.channels.fetch(POOP_CHANNEL_ID);
            const container = new ContainerBuilder()
                .addMediaGalleryComponents(
                    new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://truebeast.io/poop-rating.png')),
                )
                .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `__**${display}**__ has successfully conquered another meal passthrough!\n\n**Rating:** ${stars}`,
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`**Details:** ${details}`),
                )
                .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        '⭐️ - You are shitting water.\n⭐️⭐️ - You have bad diarrhea.\n⭐️⭐️⭐️ - Your poop is like...soft icecream...\n⭐️⭐️⭐️⭐️ - Almost perfect poop.\n⭐️⭐️⭐️⭐️⭐️ - Your poop is so perfect that you don\'t even have to wipe your ass.',
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
                .addActionRowComponents(
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('poop:rate').setLabel('Rate YOUR Poop').setEmoji('💩').setStyle(ButtonStyle.Success),
                        new ButtonBuilder().setCustomId(`poop:delete:${user.id}`).setLabel('Delete').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
                    ),
                );
            await poopChannel.send({ flags: MessageFlags.IsComponentsV2, components: [container] });
            await interaction.reply({ content: '✅ Your poop rating has been submitted!', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            console.log(`[BeastBot] 💩 Poop rating ${rating}/5 submitted by ${user.tag}`);
        } catch (e) {
            console.error('[BeastBot] Failed to post poop rating:', e.message);
            await interaction.reply({ content: '❌ Something went wrong. Try again.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'intro:modal') {
        const name        = interaction.fields.getTextInputValue('intro_name');
        const ageLocation = interaction.fields.getTextInputValue('intro_age_location');
        const about       = interaction.fields.getTextInputValue('intro_about');
        const hobbies     = interaction.fields.getTextInputValue('intro_hobbies');
        const games       = interaction.fields.getTextInputValue('intro_games');

        const user   = interaction.user;
        const member = interaction.member;

        const q = s => `> ${s.split('\n').join('\n> ')}`;

        const embedFields = [
            { name: '📍 Age & Location', value: q(ageLocation), inline: true },
            { name: '👤 About', value: q(about), inline: false },
        ];
        if (hobbies) embedFields.push({ name: '🎯 Hobbies & Interests', value: q(hobbies), inline: false });
        if (games)   embedFields.push({ name: '🎮 Games & Streams', value: q(games), inline: false });

        const embed = {
            color: 0x5865f2,
            author: { name: '👋 New Introduction!' },
            title: name,
            thumbnail: { url: user.displayAvatarURL({ dynamic: true, size: 256 }) },
            fields: embedFields,
            footer: {
                text: `@${user.username}`,
                icon_url: user.displayAvatarURL({ dynamic: true }),
            },
            timestamp: new Date().toISOString(),
        };

        try {
            if (!INTRO_CHANNEL_ID) throw new Error('INTRO_CHANNEL_ID not set');

            const introChannel = await client.channels.fetch(INTRO_CHANNEL_ID);
            const introRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('intro:start')
                    .setLabel('📝 Make your own introduction')
                    .setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(`intro:delete:${user.id}`)
                    .setLabel('🗑️ Delete this intro')
                    .setStyle(ButtonStyle.Danger),
            );
            await introChannel.send({
                content: `Welcome to the server, <@${user.id}>! 🎉`,
                embeds: [embed],
                components: [introRow],
            });
            await interaction.reply({ content: '✅ Your introduction has been posted — welcome to the community!', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            console.log(`[BeastBot] 📋 Introduction posted for ${user.tag}`);
        } catch (e) {
            console.error('[BeastBot] Failed to post introduction:', e.message);
            await interaction.reply({ content: '❌ Something went wrong posting your intro. Try again or let Kiernen know.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    // ── Imposter Game — answer modal ──────────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId === 'imp:answer_modal') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'answer') { await impReply(interaction, 'No active answer phase.'); return; }
        const player = game.players.get(interaction.user.id);
        if (!player) { await impReply(interaction, 'You are not in this game.'); return; }
        if (player.answer !== null) { await impReply(interaction, 'You already submitted your answer!'); return; }

        player.answer = interaction.fields.getTextInputValue('imp_answer_text').trim().slice(0, 200);

        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (channel) {
            try {
                const msg = await channel.messages.fetch(game.gameMsgId).catch(() => null);
                if (msg) await msg.edit({ embeds: [impAnswerEmbed(game)], components: impAnswerComponents() });
            } catch (_) {}
            // Update host's control message too
            if (game.hostMsgId) {
                try {
                    const hostMsg = await channel.messages.fetch(game.hostMsgId).catch(() => null);
                    const done = [...game.players.values()].filter(p => p.answer !== null).length;
                    if (hostMsg) await hostMsg.edit({ content: `**Host controls** — ${done}/${game.players.size} answered\nPress Reveal Answers when everyone is ready.`, components: impHostRevealComponents() });
                } catch (_) {}
            }
        }
        await impReply(interaction, '✅ Answer submitted!');
        return;
    }

    // ── Escape Room — puzzle answer modals ────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId === 'esc:cipher_modal') {
        await handleEscCipherModal(interaction);
        return;
    }
    if (interaction.isModalSubmit() && interaction.customId === 'esc:blackbox_modal') {
        await handleEscBlackboxModal(interaction);
        return;
    }
    if (interaction.isModalSubmit() && interaction.customId === 'esc:split_modal') {
        await handleEscSplitModal(interaction);
        return;
    }
    if (interaction.isModalSubmit() && interaction.customId === 'esc:final_modal') {
        await handleEscFinalModal(interaction);
        return;
    }

    // ── Traitors — select menu interactions (DM night vote + channel ban vote) ──
    if (interaction.isStringSelectMenu()) {
        if (interaction.customId.startsWith('announce:select:')) {
            await handleAnnounceSelect(interaction);
            return;
        }
        if (interaction.customId.startsWith('esc:vault:dial:')) {
            await handleEscVaultDial(interaction);
            return;
        }
        if (interaction.customId === 'trt:nightvote') {
            const channelId = traitorPlayerMap.get(interaction.user.id);
            const game      = channelId ? traitorGames.get(channelId) : null;
            if (!game || game.phase !== 'night') { await interaction.reply({ content: '❌ No active night phase.', ephemeral: true }); return; }
            const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
            if (channel) await handleTrtNightVote(interaction, game, channel);
            return;
        }
        if (interaction.customId === 'trt:banvote') {
            const game = traitorGames.get(TRT_CHANNEL_ID);
            if (!game || game.phase !== 'vote') { await interaction.reply({ content: '❌ No active vote.', ephemeral: true }); return; }
            const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
            if (channel) await handleTrtBanVote(interaction, game, channel);
            return;
        }

    }

    if (!interaction.isButton()) return;

    // ── Quarantine: unquarantine button ─────────────────────────────────────
    if (interaction.customId.startsWith('quarantine:unquarantine:')) {
        const member = interaction.member;
        const hasModRole = member?.roles?.cache?.has(MOD_ROLE_ID) || interaction.user.id === OWNER_DISCORD_ID;
        if (!hasModRole) {
            return interaction.reply({ content: 'You do not have permission to use this.', ephemeral: true });
        }
        const targetId = interaction.customId.slice('quarantine:unquarantine:'.length);
        await interaction.deferReply({ ephemeral: true });
        const guild = interaction.guild;
        let targetMember;
        try { targetMember = await guild.members.fetch(targetId); } catch (_) {}
        if (!targetMember) {
            return interaction.editReply({ content: `⚠️ Could not find that member in the server — they may have left.` });
        }
        const modTag = interaction.member?.displayName || interaction.user.username;
        await unquarantineUser(guild, targetMember, modTag);
        // Disable the button on the original message so it can't be clicked again
        const disabledRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`quarantine:unquarantine:${targetId}`)
                .setLabel(`✅ Unquarantined by ${modTag}`)
                .setStyle(ButtonStyle.Success)
                .setDisabled(true),
        );
        await interaction.message.edit({ components: [disabledRow] }).catch(() => {});
        return interaction.editReply({ content: `✅ <@${targetId}> has been unquarantined and their roles have been restored.` });
    }

    // ── Imposter Game buttons ────────────────────────────────────────────────
    if (interaction.customId === 'imp:join') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await impReply(interaction, 'No active lobby right now.'); return; }
        if (game.players.has(interaction.user.id)) { await impReply(interaction, 'You are already in the lobby!'); return; }
        if (game.players.size >= IMP_MAX_PLAYERS) { await impReply(interaction, `The lobby is full (${IMP_MAX_PLAYERS} players max).`); return; }

        game.players.set(interaction.user.id, {
            name: interaction.member?.displayName || interaction.user.username,
            answer: null,
            vote: null,
            order: game.players.size + 1,
        });
        imposterPlayerMap.set(interaction.user.id, IMPOSTER_CHANNEL_ID);

        try {
            const lobbyMsg = await interaction.message.fetch().catch(() => null);
            if (lobbyMsg) await lobbyMsg.edit({ embeds: [impLobbyEmbed(game)], components: impLobbyComponents() });
        } catch (_) {}
        await impReply(interaction, `✅ You've joined the lobby! Wait for the host to start.`);
        return;
    }

    if (interaction.customId === 'imp:start') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await impReply(interaction, 'No active lobby.'); return; }
        if (!impIsHost(interaction, game)) { await impReply(interaction, 'Only the host can start the game.'); return; }
        if (game.players.size < IMP_MIN_PLAYERS) { await impReply(interaction, `Need at least ${IMP_MIN_PLAYERS} players. Currently ${game.players.size}.`); return; }

        if (game.lobbyTimer) clearTimeout(game.lobbyTimer);
        game.phase = 'answer';

        // Pick one imposter randomly
        const playerIds = [...game.players.keys()];
        game.impostorId = playerIds[Math.floor(Math.random() * playerIds.length)];

        // Assign explanation order (shuffle)
        const shuffledOrder = playerIds.sort(() => Math.random() - 0.5);
        shuffledOrder.forEach((uid, i) => { game.players.get(uid).order = i + 1; });

        // DM all players their question
        const failed = [];
        for (const [uid, player] of game.players) {
            const isImp = uid === game.impostorId;
            try {
                const dmUser = await client.users.fetch(uid);
                await dmUser.send({
                    embeds: [{
                        color: isImp ? 0xff4444 : 0x4ade80,
                        title: isImp ? '🔴 You are the IMPOSTER!' : '🟢 Your Question',
                        description: isImp
                            ? `Everyone else got a **different question** than you. Blend in!\n\n**Your question:**\n> ${game.altQuestion}\n\nMake your answer sound like it fits the group's question. Head to <#${IMPOSTER_CHANNEL_ID}> and submit your answer!`
                            : `**Your question:**\n> ${game.realQuestion}\n\nAnswer honestly! One person got a different question — help find them. Head to <#${IMPOSTER_CHANNEL_ID}> and submit your answer!`,
                        footer: { text: 'Answer privately — only revealed when the host hits Reveal!' },
                    }],
                });
            } catch (_) {
                failed.push(player.name);
            }
        }

        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (!channel) { await impReply(interaction, 'Channel error.'); return; }

        // Delete lobby message
        const lobbyMsg = await channel.messages.fetch(game.lobbyMsgId).catch(() => null);
        if (lobbyMsg) await lobbyMsg.delete().catch(() => {});

        // Remove DM-failed players
        for (const [uid, p] of game.players) {
            if (failed.includes(p.name)) {
                if (uid === game.impostorId) {
                    // pick a new imposter
                    const remaining = [...game.players.keys()].filter(id => id !== uid);
                    game.impostorId = remaining[Math.floor(Math.random() * remaining.length)] || null;
                }
                game.players.delete(uid);
                imposterPlayerMap.delete(uid);
            }
        }

        const startEmbed = {
            color: 0xff4444,
            title: '🎮 The Imposter — Game Started!',
            description: `**${game.players.size} players** are in.\n\nCheck your DMs for your question, then submit your answer here! Answers are hidden until the host reveals them.`,
            fields: failed.length ? [{ name: '⚠️ DM Failed', value: `Could not DM: ${failed.join(', ')} — they were removed.` }] : [],
        };
        await channel.send({ embeds: [startEmbed] });

        const answerMsg = await channel.send({ embeds: [impAnswerEmbed(game)], components: impAnswerComponents() });
        game.gameMsgId = answerMsg.id;

        // Host-only control message (visible to everyone but only host can use buttons)
        const hostControlMsg = await channel.send({
            content: `**Host controls** — 0/${game.players.size} answered\nPress Reveal Answers when everyone is ready.`,
            components: impHostRevealComponents(),
        });
        game.hostMsgId = hostControlMsg.id;

        await impReply(interaction, `✅ Game started! ${failed.length ? `(${failed.length} player(s) removed — DM failed)` : 'DMs sent to all players.'}`);
        return;
    }

    if (interaction.customId === 'imp:answer') {
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'answer') return interaction.reply({ content: 'No active answer phase.', ephemeral: true });
        const player = game.players.get(interaction.user.id);
        if (!player) return interaction.reply({ content: 'You are not in this game.', ephemeral: true });
        if (player.answer !== null) return interaction.reply({ content: 'You already submitted your answer!', ephemeral: true });

        const modal = new ModalBuilder()
            .setCustomId('imp:answer_modal')
            .setTitle('Submit Your Answer');
        const answerInput = new TextInputBuilder()
            .setCustomId('imp_answer_text')
            .setLabel('Your answer (up to 200 characters)')
            .setStyle(TextInputStyle.Paragraph)
            .setMinLength(1)
            .setMaxLength(200)
            .setPlaceholder('Type your answer here...');
        modal.addComponents(new ActionRowBuilder().addComponents(answerInput));
        return interaction.showModal(modal);
    }

    if (interaction.customId === 'imp:reveal') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'answer') { await impReply(interaction, 'Nothing to reveal right now.'); return; }
        if (!impIsHost(interaction, game)) { await impReply(interaction, 'Only the host can reveal answers.'); return; }

        game.phase = 'revealed';
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (!channel) { await impReply(interaction, 'Channel error.'); return; }

        // Remove the answer-phase messages
        for (const msgId of [game.gameMsgId, game.hostMsgId]) {
            if (msgId) await channel.messages.fetch(msgId).then(m => m.delete()).catch(() => {});
        }

        const revealMsg = await channel.send({ embeds: [impRevealedEmbed(game)], components: impRevealedComponents() });
        game.gameMsgId = revealMsg.id;

        await impReply(interaction, '✅ Answers revealed!');
        return;
    }

    if (interaction.customId === 'imp:startvote') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'revealed') { await impReply(interaction, 'Not in the right phase.'); return; }
        if (!impIsHost(interaction, game)) { await impReply(interaction, 'Only the host can start voting.'); return; }

        game.phase = 'vote';
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (!channel) { await impReply(interaction, 'Channel error.'); return; }

        try {
            const revealMsg = await channel.messages.fetch(game.gameMsgId).catch(() => null);
            if (revealMsg) await revealMsg.edit({ embeds: [impRevealedEmbed(game)], components: [] });
        } catch (_) {}

        const voteMsg = await channel.send({ embeds: [impVoteEmbed(game)], components: impVoteComponents(game) });
        game.gameMsgId = voteMsg.id;

        await impReply(interaction, '✅ Voting started!');
        return;
    }

    if (interaction.customId.startsWith('imp:vote:')) {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'vote') { await impReply(interaction, 'No active vote phase.'); return; }
        const voter = game.players.get(interaction.user.id);
        if (!voter) { await impReply(interaction, 'You are not in this game.'); return; }
        if (voter.vote !== null) { await impReply(interaction, 'You already voted!'); return; }

        const targetId = interaction.customId.replace('imp:vote:', '');
        if (targetId === interaction.user.id) { await impReply(interaction, 'You cannot vote for yourself.'); return; }
        const target = game.players.get(targetId);
        if (!target) { await impReply(interaction, 'That player is not in the game.'); return; }

        voter.vote = targetId;

        // Update vote count on embed
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (channel) {
            try {
                const voteMsg = await channel.messages.fetch(game.gameMsgId).catch(() => null);
                if (voteMsg) await voteMsg.edit({ embeds: [impVoteEmbed(game)], components: impVoteComponents(game) });
            } catch (_) {}
        }

        const allVoted = [...game.players.values()].every(p => p.vote !== null);
        if (allVoted && channel) await impTallyAndReveal(game, channel);

        await impReply(interaction, `✅ Voted for **${target.name}**!${allVoted ? ' All votes in — revealing now!' : ''}`);
        return;
    }

    if (interaction.customId === 'imp:showresult') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase !== 'vote') { await impReply(interaction, 'No active vote phase.'); return; }
        if (!impIsHost(interaction, game)) { await impReply(interaction, 'Only the host can reveal the result.'); return; }
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (channel) await impTallyAndReveal(game, channel);
        await impReply(interaction, '✅ Result revealed!');
        return;
    }

    if (interaction.customId === 'imp:end') {
        await interaction.deferReply({ ephemeral: true });
        const game = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (!game || game.phase === 'ended') { await impReply(interaction, 'No active game.'); return; }
        if (!impIsHost(interaction, game)) { await impReply(interaction, 'Only the host or a moderator can end the game.'); return; }
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        const byName = interaction.member?.displayName || interaction.user.username;
        if (channel) await impEndGame(game, channel, byName);
        await impReply(interaction, 'Game ended.');
        return;
    }

    if (interaction.customId === 'imp:playagain') {
        await interaction.deferReply({ ephemeral: true });
        const existingGame = imposterGames.get(IMPOSTER_CHANNEL_ID);
        if (existingGame && existingGame.phase !== 'ended') { await impReply(interaction, 'A game is already in progress!'); return; }
        if (!interaction.member?.roles?.cache?.has(MOD_ROLE_ID) && interaction.user.id !== OWNER_DISCORD_ID) {
            // Any player can start a new lobby
        }
        const channel = await client.channels.fetch(IMPOSTER_CHANNEL_ID).catch(() => null);
        if (!channel) { await impReply(interaction, 'Channel error.'); return; }

        // Remove buttons from the result message
        try { await interaction.message.edit({ components: [] }); } catch (_) {}

        const qPair = IMPOSTER_QUESTIONS[Math.floor(Math.random() * IMPOSTER_QUESTIONS.length)];
        const newGame = {
            channelId: IMPOSTER_CHANNEL_ID,
            hostId: interaction.user.id,
            phase: 'lobby',
            players: new Map(),
            realQuestion: qPair.real,
            altQuestion: qPair.alt,
            impostorId: null,
            lobbyMsgId: null,
            gameMsgId: null,
            hostMsgId: null,
            lobbyTimer: null,
        };
        imposterGames.set(IMPOSTER_CHANNEL_ID, newGame);

        const msg = await channel.send({ embeds: [impLobbyEmbed(newGame)], components: impLobbyComponents() });
        newGame.lobbyMsgId = msg.id;
        newGame.lobbyTimer = setTimeout(async () => {
            if (newGame.phase !== 'lobby') return;
            await impEndGame(newGame, channel, null);
        }, IMP_LOBBY_TIMEOUT_MS);

        await impReply(interaction, '✅ New lobby created!');
        return;
    }

    if (interaction.customId === 'imp:endsession') {
        await interaction.deferReply({ ephemeral: true });
        try { await interaction.message.edit({ components: [] }); } catch (_) {}
        await impReply(interaction, '✅ Session ended. Thanks for playing!');
        return;
    }

    // ── Traitors Game buttons ────────────────────────────────────────────────

    if (interaction.customId === 'trt:join') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby right now.'); return; }
        if (game.players.has(interaction.user.id)) { await trtReply(interaction, 'You are already in the lobby!'); return; }
        if (game.players.size >= TRT_MAX_PLAYERS) { await trtReply(interaction, `The lobby is full (${TRT_MAX_PLAYERS} players max).`); return; }

        game.players.set(interaction.user.id, {
            name: interaction.member?.displayName || interaction.user.username,
            role: null,
            alive: true,
            order: game.players.size + 1,
        });
        traitorPlayerMap.set(interaction.user.id, TRT_CHANNEL_ID);

        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
        } catch (_) {}
        await trtReply(interaction, '✅ You joined the lobby!');
        return;
    }

    if (interaction.customId === 'trt:leave') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby to leave.'); return; }
        if (!game.players.has(interaction.user.id)) { await trtReply(interaction, 'You are not in the lobby.'); return; }
        game.players.delete(interaction.user.id);
        traitorPlayerMap.delete(interaction.user.id);
        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
        } catch (_) {}
        await trtReply(interaction, '✅ You left the lobby.');
        return;
    }

    if (interaction.customId === 'trt:start') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can start the game.'); return; }
        if (game.players.size < TRT_MIN_PLAYERS) { await trtReply(interaction, `Need at least ${TRT_MIN_PLAYERS} players to start.`); return; }

        if (game.lobbyTimer) { clearTimeout(game.lobbyTimer); game.lobbyTimer = null; }

        // Disable lobby embed buttons
        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ components: [] });
        } catch (_) {}

        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (!channel) { await trtReply(interaction, 'Could not find game channel.'); return; }

        game.hostMsgId = null; // will be set in trtStartGame
        await trtReply(interaction, '✅ Game starting! Check your DMs for your role.');
        await trtStartGame(game, channel);
        return;
    }

    if (interaction.customId === 'trt:stop') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase === 'ended') { await trtReply(interaction, 'No active game.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host or a moderator can end the game.'); return; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        const byName  = interaction.member?.displayName || interaction.user.username;
        if (channel) await trtEndGame(game, channel, null, byName);
        await trtReply(interaction, 'Game ended.');
        return;
    }

    if (interaction.customId === 'trt:opt:hidden') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can change options.'); return; }
        game.options.hiddenRoleReveal = !game.options.hiddenRoleReveal;
        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
        } catch (_) {}
        await trtReply(interaction, `Hidden Role Reveal: ${game.options.hiddenRoleReveal ? 'ON ✅' : 'OFF ⬜'}`);
        return;
    }

    if (interaction.customId === 'trt:opt:shield') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can change options.'); return; }
        game.options.shieldChallenge = !game.options.shieldChallenge;
        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
        } catch (_) {}
        await trtReply(interaction, `Shield Challenge: ${game.options.shieldChallenge ? 'ON ✅' : 'OFF ⬜'}`);
        return;
    }

    if (interaction.customId === 'trt:opt:recruit') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'lobby') { await trtReply(interaction, 'No active lobby.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can change options.'); return; }
        game.options.recruitmentTwist = !game.options.recruitmentTwist;
        try {
            const msg = await interaction.message.fetch().catch(() => null);
            if (msg) await msg.edit({ embeds: [trtLobbyEmbed(game)], components: trtLobbyComponents(game) });
        } catch (_) {}
        await trtReply(interaction, `Recruitment Twist: ${game.options.recruitmentTwist ? 'ON ✅' : 'OFF ⬜'}`);
        return;
    }

    if (interaction.customId === 'trt:resolvenight') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'night') { await trtReply(interaction, 'No active night phase.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can force-resolve the night.'); return; }
        if (game.recruitPending) { await trtReply(interaction, '⚠️ A recruitment offer is pending — wait for the player to respond.'); return; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (channel) await trtResolveNight(game, channel);
        await trtReply(interaction, '✅ Night resolved.');
        return;
    }

    if (interaction.customId === 'trt:skipdisc') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'discussion') { await trtReply(interaction, 'No active discussion phase.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can skip discussion.'); return; }
        trtClearDiscussionWarnings(game);
        if (game.phaseTimer) { clearTimeout(game.phaseTimer); game.phaseTimer = null; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (channel) await trtStartBanishmentVote(game, channel);
        await trtReply(interaction, '✅ Discussion skipped — vote started.');
        return;
    }

    if (interaction.customId === 'trt:revealvote') {
        await interaction.deferReply({ ephemeral: true });
        const game = traitorGames.get(TRT_CHANNEL_ID);
        if (!game || game.phase !== 'vote') { await trtReply(interaction, 'No active vote.'); return; }
        if (!trtIsHost(interaction, game)) { await trtReply(interaction, 'Only the host can reveal the result.'); return; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (channel) await trtResolveBanishment(game, channel);
        await trtReply(interaction, '✅ Vote resolved.');
        return;
    }

    if (interaction.customId === 'trt:recruit:accept') {
        const channelId = traitorPlayerMap.get(interaction.user.id);
        const game      = channelId ? traitorGames.get(channelId) : null;
        if (!game) { await interaction.reply({ content: '❌ No active game found.', ephemeral: true }); return; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (channel) await handleTrtRecruitAccept(interaction, game, channel);
        return;
    }

    if (interaction.customId === 'trt:recruit:decline') {
        const channelId = traitorPlayerMap.get(interaction.user.id);
        const game      = channelId ? traitorGames.get(channelId) : null;
        if (!game) { await interaction.reply({ content: '❌ No active game found.', ephemeral: true }); return; }
        const channel = await client.channels.fetch(TRT_CHANNEL_ID).catch(() => null);
        if (channel) await handleTrtRecruitDecline(interaction, game, channel);
        return;
    }

    // ── Escape Room Game ───────────────────────────────────────────────────────
    if (interaction.customId.startsWith('esc:')) {
        await handleEscButton(interaction);
        return;
    }

    // ── Coloured card buttons (non-link, generated by Discord Cards tool) ─────

    // ── Ranks info button ──────────────────────────────────────────────────────
    if (interaction.customId === 'lbranks') {
        await interaction.reply({ embeds: [buildRanksEmbed()], ephemeral: true });
        return;
    }

    // ── Leaderboard buttons (lbt/lbp/lbn/lbx/lbclose prefixes) ──────────────
    if (/^lb[tpnx]/.test(interaction.customId) || interaction.customId === 'lbclose') {
        if (interaction.customId === 'lbx') { await interaction.deferUpdate(); return; }
        if (interaction.customId === 'lbclose') {
            await interaction.deferUpdate();
            leaderboardOwners.delete(interaction.message.id);
            await interaction.deleteReply();
            return;
        }
        // Only the person who invoked /leaderboard can use the buttons
        const ownerId = leaderboardOwners.get(interaction.message.id);
        if (ownerId && interaction.user.id !== ownerId) {
            await interaction.reply({ content: '❌ Only the person who opened this leaderboard can use these buttons.', ephemeral: true });
            return;
        }
        // lbt:type:period  |  lbp:type:period  |  lbn:type:period:page
        const parts = interaction.customId.split(':');
        const type   = parts[1];
        const period = parts[2];
        const page   = parseInt(parts[3] || '0', 10);
        await interaction.deferUpdate();
        try {
            const { buffer, page: safePage, totalPages } = await generateLeaderboardImage(type, period, page);
            const attachment = new AttachmentBuilder(buffer, { name: 'leaderboard.png' });
            const components = buildLeaderboardComponents(type, period, safePage, totalPages);
            await interaction.editReply({ files: [attachment], components });
        } catch (e) {
            console.error('[BeastBot] leaderboard button image failed:', e.message);
        }
        return;
    }

    // Intro delete button — original poster or mod only; shows confirmation first
    if (interaction.customId.startsWith('intro:delete:')) {
        const originalUserId = interaction.customId.split(':')[2];
        const isMod = MOD_ROLE_ID && interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
        const isOwner = interaction.user.id === originalUserId;
        if (!isOwner && !isMod) {
            await interaction.reply({ content: 'Only the person who posted this intro or a mod can delete it.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }
        const confirmRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`intro:confirm_delete:${interaction.message.id}`)
                .setLabel('Yes, delete it')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('intro:cancel_delete')
                .setLabel('Cancel')
                .setStyle(ButtonStyle.Secondary),
        );
        await interaction.reply({
            content: '⚠️ Are you sure you want to delete this introduction? This can\'t be undone.',
            components: [confirmRow],
            ephemeral: true,
        });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // Intro delete confirmed
    if (interaction.customId.startsWith('intro:confirm_delete:')) {
        const messageId = interaction.customId.split(':')[2];
        try {
            const msg = await interaction.channel.messages.fetch(messageId);
            await msg.delete();
        } catch (_) {}
        await interaction.update({ content: '🗑️ Introduction deleted.', components: [] });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // Intro delete cancelled
    if (interaction.customId === 'intro:cancel_delete') {
        await interaction.update({ content: '👍 Cancelled — nothing was deleted.', components: [] });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // ── Thoughts channel ──────────────────────────────────────────────────────

    // "Share a Thought" button — shows anonymous vs public choice
    if (interaction.customId === 'thought:start') {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('thought:open:anon')
                .setLabel('🎭 Anonymous')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('thought:open:public')
                .setLabel('📢 Post with my name')
                .setStyle(ButtonStyle.Primary),
        );
        await interaction.reply({
            content: 'How would you like to post your thought?',
            components: [row],
            ephemeral: true,
        });
        return;
    }

    // Anonymous or public — open the thought modal
    if (interaction.customId === 'thought:open:anon' || interaction.customId === 'thought:open:public') {
        const isAnon = interaction.customId === 'thought:open:anon';
        const modal = new ModalBuilder()
            .setCustomId(`thought:modal:${isAnon ? 'anon' : 'public'}`)
            .setTitle(isAnon ? '🎭 Share Anonymously' : '📢 Share with Your Name');
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_text')
                    .setLabel('Your thought')
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder('Share what\'s on your mind...')
                    .setRequired(true)
                    .setMaxLength(1000),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_link_url')
                    .setLabel('Link URL (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('https://example.com')
                    .setRequired(false)
                    .setMaxLength(500),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_link_label')
                    .setLabel('Link label (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('e.g. Check this out — defaults to the URL if left blank')
                    .setRequired(false)
                    .setMaxLength(100),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_image_url')
                    .setLabel('Image URL (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('https://example.com/image.png')
                    .setRequired(false)
                    .setMaxLength(500),
            ),
        );
        await interaction.showModal(modal);
        return;
    }

    // ── Poop rating button ────────────────────────────────────────────────────
    if (interaction.customId === 'poop:rate') {
        const modal = new ModalBuilder()
            .setCustomId('poop:modal')
            .setTitle('Rate YOUR Poop!');
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('poop_rating')
                    .setLabel('Poop Scale Rating From 1-5?')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('1 - 5')
                    .setRequired(true)
                    .setMaxLength(1),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('poop_details')
                    .setLabel('Details?')
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder('What have you been eating? How do you feel?')
                    .setRequired(true)
                    .setMaxLength(1000),
            ),
        );
        await interaction.showModal(modal);
        return;
    }

    // ── Poop delete button ────────────────────────────────────────────────────
    if (interaction.customId.startsWith('poop:delete:')) {
        const submitterId = interaction.customId.split(':')[2];
        const userId      = interaction.user.id;
        const member      = interaction.member;
        const isSubmitter = userId === submitterId;
        const isMod       = member?.roles?.cache?.has(MOD_ROLE_ID);
        const isOwner     = userId === OWNER_DISCORD_ID;

        if (!isSubmitter && !isMod && !isOwner) {
            await interaction.reply({ content: '❌ Only the person who submitted this rating, a mod, or the server owner can delete it.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }

        try {
            await interaction.message.delete();
            await interaction.reply({ content: '✅ Rating deleted.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 3000);
        } catch (e) {
            console.error('[BeastBot] Failed to delete poop rating:', e.message);
            await interaction.reply({ content: '❌ Could not delete this message.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    // Thought edit button — original poster only
    if (interaction.customId.startsWith('thought:edit:')) {
        const originalUserId = interaction.customId.split(':')[2];
        if (interaction.user.id !== originalUserId) {
            await interaction.reply({ content: 'Only the person who posted this thought can edit it.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }
        // Extract current text and link from the embed/components
        const currentDesc  = interaction.message.embeds[0]?.description || '';
        const currentText  = currentDesc.includes('\n') ? currentDesc.slice(currentDesc.indexOf('\n') + 1) : '';
        const isAnon       = currentDesc.includes('**Anonymous User**');
        const linkBtn      = interaction.message.components.flatMap(r => r.components).find(b => b.style === 5);
        const currentUrl   = linkBtn?.url || '';
        const currentLabel = (linkBtn?.label === '🔗 Link' ? '' : linkBtn?.label) || '';
        const currentImage = interaction.message.embeds[0]?.image?.url || '';
        const modal = new ModalBuilder()
            .setCustomId(`thought:edit_modal:${interaction.message.id}:${isAnon ? 'anon' : 'public'}`)
            .setTitle('✏️ Edit Your Thought');
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_text')
                    .setLabel('Your thought')
                    .setStyle(TextInputStyle.Paragraph)
                    .setValue(currentText)
                    .setRequired(true)
                    .setMaxLength(1000),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_link_url')
                    .setLabel('Link URL (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('https://example.com')
                    .setValue(currentUrl)
                    .setRequired(false)
                    .setMaxLength(500),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_link_label')
                    .setLabel('Link label (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('e.g. Check this out — defaults to the URL if left blank')
                    .setValue(currentLabel)
                    .setRequired(false)
                    .setMaxLength(100),
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('thought_image_url')
                    .setLabel('Image URL (optional)')
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder('https://example.com/image.png')
                    .setValue(currentImage)
                    .setRequired(false)
                    .setMaxLength(500),
            ),
        );
        await interaction.showModal(modal);
        return;
    }

    // Thought delete button — original poster, mod, or server owner only
    if (interaction.customId.startsWith('thought:delete:')) {
        const originalUserId = interaction.customId.split(':')[2];
        const isPoster      = interaction.user.id === originalUserId;
        const isMod         = MOD_ROLE_ID && interaction.member?.roles?.cache?.has(MOD_ROLE_ID);
        const isServerOwner = interaction.user.id === OWNER_DISCORD_ID;
        if (!isPoster && !isMod && !isServerOwner) {
            await interaction.reply({ content: 'Only the person who posted this thought, a mod, or the server owner can delete it.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }
        const confirmRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`thought:confirm_delete:${interaction.message.id}`)
                .setLabel('Yes, delete it')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('thought:cancel_delete')
                .setLabel('Cancel')
                .setStyle(ButtonStyle.Secondary),
        );
        await interaction.reply({
            content: '⚠️ Are you sure you want to delete this thought? This can\'t be undone.',
            components: [confirmRow],
            ephemeral: true,
        });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // Thought delete confirmed
    if (interaction.customId.startsWith('thought:confirm_delete:')) {
        const messageId = interaction.customId.split(':')[2];
        try {
            const msg = await interaction.channel.messages.fetch(messageId);
            await msg.delete();
        } catch (_) {}
        await interaction.update({ content: '🗑️ Thought deleted.', components: [] });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // Thought delete cancelled
    if (interaction.customId === 'thought:cancel_delete') {
        await interaction.update({ content: '👍 Cancelled — nothing was deleted.', components: [] });
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // Thought discuss — create a thread on the message
    if (interaction.customId === 'thought:thread') {
        const msg = interaction.message;
        if (msg.thread) {
            await interaction.reply({ content: `💬 There's already a discussion thread here: ${msg.thread}`, ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
            return;
        }
        const desc = msg.embeds[0]?.description || '';
        const text = desc.includes('\n') ? desc.slice(desc.indexOf('\n') + 1) : desc;
        const threadName = text.slice(0, 50).trim() || '💭 Discussion';
        try {
            const thread = await msg.startThread({ name: threadName, autoArchiveDuration: 1440 });
            await interaction.reply({ content: `💬 Thread created — head over to ${thread} to discuss!`, ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        } catch (e) {
            console.error('[BeastBot] Failed to create thought thread:', e.message);
            await interaction.reply({ content: '❌ Could not create a thread. Let Kiernen know.', ephemeral: true });
            setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        }
        return;
    }

    // Intro button — opens the modal, or tells them they've already done it
    if (interaction.customId === 'intro:start') {
        if (await hasIntroduced(interaction.user.id)) {
            await interaction.reply({ content: 'You\'ve already introduced yourself — check the channel! 👀', ephemeral: true });
            return;
        }
        const modal = new ModalBuilder()
            .setCustomId('intro:modal')
            .setTitle('👋 Introduce Yourself!');

        const fields = [
            new TextInputBuilder()
                .setCustomId('intro_name')
                .setLabel('What should we call you?')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('e.g. Alex')
                .setRequired(true)
                .setMaxLength(50),
            new TextInputBuilder()
                .setCustomId('intro_age_location')
                .setLabel('Age & where are you from?')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('e.g. 24, London, UK')
                .setRequired(true)
                .setMaxLength(100),
            new TextInputBuilder()
                .setCustomId('intro_about')
                .setLabel('Tell us about yourself')
                .setStyle(TextInputStyle.Paragraph)
                .setPlaceholder('Who are you? What do you do? Job, streaming, content creation...')
                .setRequired(true)
                .setMaxLength(500),
            new TextInputBuilder()
                .setCustomId('intro_hobbies')
                .setLabel('Hobbies & interests')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('e.g. Photography, football, cooking...')
                .setRequired(false)
                .setMaxLength(200),
            new TextInputBuilder()
                .setCustomId('intro_games')
                .setLabel('Favourite games & streams')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('e.g. Valorant, Minecraft — Twitch: username')
                .setRequired(false)
                .setMaxLength(200),
        ];

        modal.addComponents(fields.map(f => new ActionRowBuilder().addComponents(f)));
        await interaction.showModal(modal);
        return;
    }

    // Discadia bump confirm — DISABLED (Discadia reminder removed)
    // if (interaction.customId === 'discadia:bumped') {
    //     if (interaction.user.id !== OWNER_DISCORD_ID) {
    //         await interaction.reply({ content: 'Only Kiernen can confirm this one!', ephemeral: true });
    //         return;
    //     }
    //     await interaction.update({
    //         content: '✅ Discadia bumped! Next reminder in 24 hours.',
    //         components: [],
    //     });
    //     scheduleDiscadiaReminder(DISCADIA_INTERVAL);
    //     console.log('[BeastBot] Discadia bump confirmed — 24h timer started');
    //     return;
    // }

    // ── Unscramble leaderboard navigation buttons (usclb:) ───────────────────
    if (interaction.customId.startsWith('usclb:')) {
        const view = interaction.customId.split(':')[1]; // 'week', 'alltime', or 'close'
        if (view === 'close') {
            await interaction.deferUpdate();
            unscrambleLbOwners.delete(interaction.message.id);
            await interaction.deleteReply();
            return;
        }
        const ownerId = unscrambleLbOwners.get(interaction.message.id);
        if (ownerId && interaction.user.id !== ownerId) {
            await interaction.reply({ content: '❌ Only the person who opened this leaderboard can use these buttons.', ephemeral: true });
            return;
        }
        await interaction.deferUpdate();
        await interaction.editReply(buildUnscrambleLbPayload(view));
        return;
    }

    // ── Unscramble duel: accept/decline buttons ──────────────────────────────
    if (interaction.customId.startsWith('duel:accept:') || interaction.customId.startsWith('duel:decline:')) {
        const parts  = interaction.customId.split(':');
        const action = parts[1];
        const duelId = parts[2];
        const duel   = unscrambleDuels.get(duelId);

        if (!duel || duel.status !== 'pending') {
            await interaction.reply({ content: '❌ This challenge has already expired or been resolved.', ephemeral: true });
            return;
        }
        if (interaction.user.id !== duel.opponentId) {
            await interaction.reply({ content: '❌ This challenge isn\'t for you!', ephemeral: true });
            return;
        }

        if (action === 'decline') {
            duel.status = 'done';
            unscrambleDuels.delete(duelId);
            await interaction.update({
                embeds: [{ color: 0x888888, description: `❌ <@${duel.opponentId}> declined the duel challenge from <@${duel.challengerId}>.` }],
                components: [],
            });
            return;
        }

        // Accept — update the embed immediately then set up the thread
        duel.status = 'active';
        await interaction.update({
            embeds: [{ color: 0x00cc44, description: `✅ <@${duel.opponentId}> accepted! Creating the duel thread...` }],
            components: [],
        });

        const channel = await client.channels.fetch(UNSCRAMBLE_CHANNEL_ID).catch(() => null);
        if (!channel) {
            duel.status = 'done';
            unscrambleDuels.delete(duelId);
            return;
        }

        const challengerMember = await interaction.guild.members.fetch(duel.challengerId).catch(() => null);
        const opponentMember   = await interaction.guild.members.fetch(duel.opponentId).catch(() => null);
        const threadName = `⚔️ ${challengerMember?.displayName ?? 'Player 1'} vs ${opponentMember?.displayName ?? 'Player 2'}`;

        const thread = await channel.threads.create({
            name: threadName.slice(0, 100),
            type: ChannelType.GuildPrivateThread,
            invitable: false,
        }).catch(e => { console.error('[BeastBot] Duel thread create failed:', e.message); return null; });

        if (!thread) {
            duel.status = 'done';
            unscrambleDuels.delete(duelId);
            await interaction.followUp({ content: '❌ Failed to create the duel thread. Please try again.', ephemeral: true }).catch(() => {});
            return;
        }

        duel.threadId = thread.id;
        await thread.members.add(duel.challengerId).catch(() => {});
        await thread.members.add(duel.opponentId).catch(() => {});

        await thread.send({ embeds: [{
            color: 0xff9900,
            title: '⚔️ 1v1 Unscramble Duel — Let\'s go!',
            description: `<@${duel.challengerId}> vs <@${duel.opponentId}>\n\n🎯 **First to ${duel.target} correct words wins!**\n\nType your guesses here — one word at a time, first correct answer gets the point. Good luck!`,
            timestamp: new Date().toISOString(),
        }] }).catch(() => {});

        await duelPostNextWord(duel).catch(() => {});
        return;
    }

    // ── VIP: perk role toggle button ─────────────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('vip:perk:')) {
        const roleId = interaction.customId.split(':')[2];
        const perk   = VIP_PERK_ROLES.find(p => p.id === roleId);
        const member = interaction.member;
        if (!perk || !member) { await interaction.reply({ content: '❌ Could not find that perk role.', ephemeral: true }); return; }
        try {
            await interaction.deferUpdate();
            const maxTier = Math.max(
                member.premiumSinceTimestamp ? 1 : 0,
                getMemberTwitchTier(member),
                getMemberYoutubeTier(member),
            );
            if (maxTier < perk.minTier) {
                await interaction.followUp({ content: `🔒 **${perk.label}** requires Tier ${perk.minTier} VIP.`, ephemeral: true });
                return;
            }
            const role = interaction.guild.roles.cache.get(roleId);
            const roleName = role?.name || perk.label;
            let action;
            if (member.roles.cache.has(roleId)) {
                await member.roles.remove(roleId);
                action = `Removed **${roleName}**`;
            } else {
                await member.roles.add(roleId);
                action = `Added **${roleName}**`;
            }
            const embed    = { ...getVipStatusEmbed(member), footer: { text: `✅ ${action}` } };
            const perkRows = buildVipPerkPanel(maxTier, member.roles.cache);
            await interaction.editReply({ embeds: [embed], components: perkRows });
        } catch (e) {
            await interaction.followUp({ content: `❌ Could not update role: ${e.message}`, ephemeral: true });
        }
        return;
    }

    // ── Reaction Roles: role toggle button ───────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('rr:role:')) {
        const parts   = interaction.customId.split(':');
        const panelId = parts[2];
        const roleId  = parts[3];
        const member  = interaction.member;
        if (!member) { await interaction.reply({ content: '❌ Could not find your member data.', ephemeral: true }); return; }
        try {
            const role = interaction.guild.roles.cache.get(roleId);
            const roleName = role?.name || 'that role';
            if (member.roles.cache.has(roleId)) {
                await member.roles.remove(roleId);
                await interaction.reply({ content: `✅ Removed the **${roleName}** role.`, ephemeral: true });
            } else {
                await member.roles.add(roleId);
                await interaction.reply({ content: `✅ Added the **${roleName}** role!`, ephemeral: true });
            }
        } catch (e) {
            await interaction.reply({ content: `❌ Could not update your role: ${e.message}`, ephemeral: true });
        }
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    // ── Reaction Roles: edit panel button ────────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('rr:edit:')) {
        try {
            if (interaction.user.id !== OWNER_DISCORD_ID) {
                await interaction.reply({ content: '❌ Only the server owner can edit panels.', ephemeral: true });
                return;
            }
            const panelId = interaction.customId.split(':')[2];
            const panel   = reactionRoles.get(panelId);
            if (!panel) {
                await interaction.reply({ content: '❌ Panel not found — please re-create it with `/role-panel create`.', ephemeral: true });
                return;
            }
            const btnsText = (panel.buttons || []).map(b => `${b.emoji} | ${b.label} | ${b.roleId}`).join('\n');
            const modal = new ModalBuilder()
                .setCustomId(`rr:edit_modal:${panelId}`)
                .setTitle('Edit Role Panel');
            modal.addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('rr_title').setLabel('Title').setStyle(TextInputStyle.Short).setValue(panel.title || 'Title').setRequired(true).setMaxLength(80)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('rr_description').setLabel('Description').setStyle(TextInputStyle.Paragraph).setValue(panel.description || 'Description').setRequired(true).setMaxLength(500)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('rr_buttons')
                        .setLabel('Buttons (emoji | label | roleId per line)')
                        .setStyle(TextInputStyle.Paragraph)
                        .setValue(btnsText || '🎮 | Label | roleId')
                        .setRequired(true)
                        .setMaxLength(1000)
                        .setPlaceholder('🎮 | Gamer | 123456789012345678')
                ),
            );
            await interaction.showModal(modal);
        } catch (e) {
            console.error('[BeastBot] rr:edit error:', e);
            try { await interaction.reply({ content: `❌ Error: ${e.message}`, ephemeral: true }); } catch {}
        }
        return;
    }

    // ── Reaction Roles: edit modal submit ────────────────────────────────────
    if (interaction.isModalSubmit() && interaction.customId.startsWith('rr:edit_modal:')) {
        const panelId = interaction.customId.split(':')[2];
        const panel   = reactionRoles.get(panelId);
        if (!panel) { await interaction.reply({ content: '❌ Panel not found.', ephemeral: true }); return; }

        const newTitle       = interaction.fields.getTextInputValue('rr_title').trim();
        const newDescription = interaction.fields.getTextInputValue('rr_description').trim();
        const btnsRaw        = interaction.fields.getTextInputValue('rr_buttons').trim();

        const newButtons = [];
        for (const line of btnsRaw.split('\n')) {
            const parts = line.split('|').map(s => s.trim());
            if (parts.length < 3) continue;
            const [emoji, label, rawId] = parts;
            if (!emoji || !label || !rawId) continue;
            const roleId = rawId.replace(/\D/g, '');
            const role   = interaction.guild.roles.cache.get(roleId);
            if (!role) continue;
            newButtons.push({ emoji, label, roleId: role.id, roleName: role.name });
        }

        if (newButtons.length === 0) {
            await interaction.reply({ content: '❌ No valid buttons parsed. Format: `emoji | Label | roleId` (one per line)', ephemeral: true });
            return;
        }

        try {
            const ch  = await client.channels.fetch(REACTION_ROLES_CHANNEL_ID);
            const msg = await ch.messages.fetch(panel.messageId);
            await msg.edit({
                embeds: [{ color: 0x5865f2, title: newTitle, description: newDescription, footer: { text: 'Click a button to add or remove that role' } }],
                components: buildRolePanelComponents(panelId, newButtons),
            });
            panel.title       = newTitle;
            panel.description = newDescription;
            panel.buttons     = newButtons;
            reactionRoles.set(panelId, panel);
            saveDiscordBackup().catch(() => {});
            await interaction.reply({ content: '✅ Panel updated!', ephemeral: true });
        } catch (e) {
            await interaction.reply({ content: `❌ Failed to update: ${e.message}`, ephemeral: true });
        }
        setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
        return;
    }

    if (!interaction.customId.startsWith('answer:') && !interaction.customId.startsWith('skip:')) return;

    if (interaction.user.id !== OWNER_DISCORD_ID) {
        await interaction.reply({ content: 'These buttons aren\'t for you 👀', ephemeral: true });
        return;
    }

    const [action, questionId] = interaction.customId.split(':');
    const qData = questionQueue.get(questionId);

    if (!qData) {
        await interaction.update({ content: interaction.message.content + '\n\n~~Already handled.~~', components: [] });
        return;
    }

    if (action === 'skip') {
        questionQueue.delete(questionId);
        await interaction.update({ content: interaction.message.content + '\n\n~~Skipped.~~', components: [] });
        return;
    }

    if (action === 'answer') {
        const dmChannelId = interaction.channelId;
        activeSession.set(dmChannelId, { ...qData, questionId, state: 'awaiting_answer' });
        questionQueue.delete(questionId);
        await interaction.update({
            content: interaction.message.content + '\n\n_Go ahead — type your answer below._',
            components: [],
        });
        return;
    }
});

// ── New member join — send intro prompt DM ────────────────────────────────────


// ── Messages ──────────────────────────────────────────────────────────────────

client.on('messageCreate', async (message) => {
    // Custom VC panel channel: anything posted pushes the panel back to the bottom
    cvcNoteMessage(message);

    // Counting channel game
    if (message.channel.id === COUNTING_CHANNEL_ID) {
        await handleCountingMessage(message);
        return;
    }

    // Unscramble game
    if (message.channel.id === UNSCRAMBLE_CHANNEL_ID) {
        await handleUnscrambleMessage(message);
        return;
    }

    // Unscramble duels (private threads)
    if (message.channel.isThread?.()) {
        const duel = [...unscrambleDuels.values()].find(d => d.threadId === message.channel.id && d.status === 'active');
        if (duel) {
            await handleDuelMessage(message, duel).catch(() => {});
            return;
        }
    }

    // Detect Disboard bump success — reset the 2h reminder timer
    if (message.author.id === DISBOARD_BOT_ID && message.channel.id === BUMP_CHANNEL_ID) {
        const hasBumpDone = message.embeds?.some(e =>
            (e.description || '').toLowerCase().includes('bump done')
        );
        if (hasBumpDone) {
            const bumper = message.interaction?.user;
            console.log(`[BeastBot] Disboard bump detected by ${bumper?.tag ?? 'unknown'} — resetting 2h timer`);
            scheduleBumpReminder(bumper?.id);
            recordBump(bumper?.id);
        }
        return;
    }

    // Detect Discadia bump success — DISABLED (Discadia reminder removed)
    // if (message.author.id === DISCADIA_BOT_ID && message.channel.id === BUMP_CHANNEL_ID) {
    //     if (message.content.toLowerCase().includes('has been successfully bumped')) {
    //         console.log('[BeastBot] Discadia bump detected — resetting 24h timer');
    //         scheduleDiscadiaReminder(DISCADIA_INTERVAL);
    //     }
    //     return;
    // }

    if (message.author.bot) return;

    // ── NSFW image/link scan — runs first; the message is gone before anything else touches it ──
    if (message.guild && message.attachments?.size) {
        const handled = await checkMessageForNsfwContent(message).catch(e => {
            console.error('[Security] checkMessageForNsfwContent failed:', e.message);
            return false;
        });
        if (handled) return;
    }
    if (message.guild && message.content) {
        const handled = await checkMessageForNsfwLinks(message).catch(e => {
            console.error('[Security] checkMessageForNsfwLinks failed:', e.message);
            return false;
        });
        if (handled) return;
    }

    // Set by the automatic spam-containment triggers below — when true, this message was
    // part of a flagged incident, so it's skipped for XP ("ignore blocked/deleted spam").
    let containmentTriggered = false;

    // ── Quarantine: mark as responded / detect unusual activity ──────────────
    if (message.guild) {
        const uid = message.author.id;
        const now = Date.now();

        // If quarantined, only messages in the quarantine channel count as a response
        if (quarantinedUsers.has(uid)) {
            if (message.channelId === QUARANTINE_CHANNEL_ID) {
                const qData = quarantinedUsers.get(uid);
                if (!qData.responded) {
                    qData.responded = true;
                    if (MOD_CHANNEL_ID) {
                        const modCh = await client.channels.fetch(MOD_CHANNEL_ID).catch(() => null);
                        if (modCh) {
                            const row = new ActionRowBuilder().addComponents(
                                new ButtonBuilder()
                                    .setCustomId(`quarantine:unquarantine:${uid}`)
                                    .setLabel('✅ Unquarantine & Restore Roles')
                                    .setStyle(ButtonStyle.Success),
                            );
                            await modCh.send({
                                embeds: [buildLogEmbed({
                                    color:       0x00CC44,
                                    user:        message.author,
                                    description: `✅ <@${uid}> **responded** after quarantine — auto-ban cancelled.\nClick below to unquarantine them and restore their roles.`,
                                })],
                                components: [row],
                            }).catch(() => {});
                        }
                    }
                    console.log(`[BeastBot] ✅ Quarantined user ${message.author.tag} responded — auto-ban cancelled`);
                }
            }
        } else if (!SPAM_EXEMPT_CHANNEL_IDS.has(message.channelId)) {
            // Unusual in-server activity detection (skipped for high-activity game channels)
            const RATE_WINDOW_MS    = 60 * 1000;
            const MENTION_WINDOW_MS = 2 * 60 * 1000;

            let track = userActivityTrack.get(uid) || { msgs: [], mentionSet: new Set(), mentionWindowStart: now };

            // Purge messages outside the rate window — store {ts, id, channelId} so we can delete them
            track.msgs = track.msgs.filter(m => now - m.ts < RATE_WINDOW_MS);
            track.msgs.push({ ts: now, id: message.id, channelId: message.channelId });

            // Track unique mentions within 2-min window
            const mentionedNow = [...message.mentions.users.keys()].filter(id => id !== uid);
            if (now - track.mentionWindowStart > MENTION_WINDOW_MS) {
                track.mentionSet = new Set();
                track.mentionWindowStart = now;
            }
            for (const id of mentionedNow) track.mentionSet.add(id);

            userActivityTrack.set(uid, track);

            // Bulk-delete all tracked messages for this user from the relevant channels
            const bulkDeleteTracked = async () => {
                const byChannel = new Map();
                for (const m of track.msgs) {
                    if (!byChannel.has(m.channelId)) byChannel.set(m.channelId, []);
                    byChannel.get(m.channelId).push(m.id);
                }
                for (const [chId, ids] of byChannel) {
                    const ch = message.guild.channels.cache.get(chId)
                        || await message.guild.channels.fetch(chId).catch(() => null);
                    if (!ch?.isTextBased()) continue;
                    if (ids.length >= 2) {
                        await ch.bulkDelete(ids, true).catch(() => {});
                    } else {
                        await ch.messages.fetch(ids[0]).then(m => m.delete()).catch(() => {});
                    }
                }
            };

            // Flag: rapid message flooding (15+ in 60s)
            if (track.msgs.length >= 15) {
                await quarantineUser(message.guild, message.member,
                    `Unusual DM activity: rapid message flooding (${track.msgs.length} msgs in 60s)`);
                await bulkDeleteTracked();
            // Flag: mass-mentioning 6+ unique users within 2 min
            } else if (track.mentionSet.size >= 6) {
                await quarantineUser(message.guild, message.member,
                    `Unusual DM activity: mass-mentioning ${track.mentionSet.size} unique users within 2 minutes`);
                await bulkDeleteTracked();
            // Flag: DM-soliciting phrases from a new account (< 7 days old)
            } else {
                const accountAgeDays = (now - message.author.createdTimestamp) / 86400000;
                if (accountAgeDays < 7) {
                    const content = message.content;
                    const dmSoliciting = /check\s+your\s+dms?|i\s+(?:just\s+)?dm[d']?(?:\s+you)?|sent?\s+(?:you\s+)?a\s+(?:dm|pm|message)|free\s+nitro|gift\s+(?:card|code)|click\s+(?:here|this\s+link)/i;
                    if (dmSoliciting.test(content)) {
                        await quarantineUser(message.guild, message.member,
                            `Unusual DM activity: DM-soliciting content from new account (${Math.floor(accountAgeDays * 24)}h old)`);
                        await message.delete().catch(() => {});
                    }
                }
            }

            // Clean up tracking for long-idle users
            if (track.msgs.length === 0 && now - track.mentionWindowStart > 10 * 60 * 1000) {
                userActivityTrack.delete(uid);
            }

            // ── Automatic spam containment (light/fast: timeout + alert, not full quarantine) ──
            // Only runs if the heavier quarantine checks above didn't already act on this message.
            if (!quarantinedUsers.has(uid) && !restrictedMembers.has(uid)) {
                // Trigger: N messages within a short window (default 5/10s)
                let flood = spamMsgWindow.get(uid) || [];
                flood = flood.filter(m => now - m.ts < securityConfig.floodWindowMs);
                flood.push({ ts: now, channelId: message.channelId, messageId: message.id });
                spamMsgWindow.set(uid, flood);
                if (flood.length >= securityConfig.floodMsgCount) {
                    containmentTriggered = true;
                    spamMsgWindow.delete(uid);
                    await applySecurityRestriction(message.member,
                        `Message flooding: ${flood.length} messages within ${Math.round(securityConfig.floodWindowMs / 1000)}s`,
                        { triggerSource: 'auto' }).catch(() => {});
                }

                // Trigger: N near-identical messages across 2+ channels within a short window
                if (!containmentTriggered) {
                    const normalizedDup = message.content.trim().toLowerCase().replace(/\s+/g, ' ');
                    if (normalizedDup) {
                        let dup = dupContentTrack.get(uid) || [];
                        dup = dup.filter(m => now - m.ts < securityConfig.dupWindowMs);
                        dup.push({ ts: now, channelId: message.channelId, hash: normalizedDup, messageId: message.id });
                        dupContentTrack.set(uid, dup);
                        const matching = dup.filter(m => m.hash === normalizedDup);
                        const distinctChannels = new Set(matching.map(m => m.channelId));
                        if (matching.length >= securityConfig.dupMsgCount && distinctChannels.size >= securityConfig.dupChannelCount) {
                            containmentTriggered = true;
                            dupContentTrack.delete(uid);
                            await applySecurityRestriction(message.member,
                                `Cross-channel duplicate spam: ${matching.length} identical messages across ${distinctChannels.size} channels`,
                                { triggerSource: 'auto' }).catch(() => {});
                        }
                    }
                }
            }
        }
    }

    // ── Invite link detection ─────────────────────────────────────────────────
    if (message.guild) {
        const inviteRegex = /discord\.gg\/\S+|discord(?:app)?\.com\/invite\/\S+/gi;
        const inviteMatches = message.content.match(inviteRegex);
        if (inviteMatches) {
            await sendLog(message.guild, buildLogEmbed({
                color: LOG_COLORS.warn,
                user: message.author,
                description: `📨 <@${message.author.id}> **posted an invite link** in <#${message.channelId}>\n\`${inviteMatches[0]}\``,
            }));
        }
    }

    // ── Instagram link previews (any channel, thread, forum post or VC chat) ───
    // Fire-and-forget: a slow scrape or reel download must never hold up XP/AFK/etc.
    if (message.guild && botFeatures.instagramPreviews && message.content) {
        handleInstagramPreviews(message).catch(e => console.warn('[Instagram Preview] handler failed:', e.message));
    }

    // ── AFK system ───────────────────────────────────────────────────────────
    if (message.guild) {
        // Check if this user is AFK and just came back
        const afkData = afkUsers.get(message.author.id);
        if (afkData && !message.content.toLowerCase().startsWith('!!afk')) {
            const member = message.member;
            // Remove AFK regardless of whether they're still in voice
            afkUsers.delete(message.author.id);
            try {
                await member.setNickname(afkData.originalNickname);
            } catch (e) {
                console.error('[BeastBot] Failed to restore nickname:', e.message);
            }
            const voiceChannel = member?.voice?.channel;
            if (voiceChannel) {
                try {
                    const duration = Math.round((Date.now() - afkData.timestamp) / 60000);
                    let timeStr;
                    if (duration < 60) timeStr = `${duration}m`;
                    else timeStr = `${Math.floor(duration / 60)}h ${duration % 60}m`;
                    await voiceChannel.send(`👋 **${afkData.originalNickname}** is back! (was AFK for ${timeStr} — *${afkData.reason}*)`);
                } catch (e) {
                    console.error('[BeastBot] Failed to announce AFK return in VC text:', e.message);
                }
            }
            console.log(`[BeastBot] AFK removed for ${message.author.tag}`);
        }

        // AFK is now handled via /afk slash command

        // Check if anyone pinged or replied to an AFK user
        const mentionedUsers = message.mentions.users;
        const repliedUserId  = message.reference ? (await message.channel.messages.fetch(message.reference.messageId).catch(() => null))?.author?.id : null;
        const pingedIds = [...mentionedUsers.keys()];
        if (repliedUserId && !pingedIds.includes(repliedUserId)) pingedIds.push(repliedUserId);

        for (const id of pingedIds) {
            const afk = afkUsers.get(id);
            if (afk) {
                const duration = Math.round((Date.now() - afk.timestamp) / 60000);
                let timeStr;
                if (duration < 60) timeStr = `${duration}m`;
                else timeStr = `${Math.floor(duration / 60)}h ${duration % 60}m`;
                await message.reply(`💤 **${afk.originalNickname}** is currently AFK: *${afk.reason}* (${timeStr} ago)`);
                break; // only notify once per message
            }
        }

        // !! prefix commands
        const msgContent = message.content.trim();

        if (msgContent === '!!testcard' && message.author.id === OWNER_DISCORD_ID) {
            const buffer = await generateTestCard();
            const attachment = new AttachmentBuilder(buffer, { name: 'card.png' });
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel('Play')
                    .setStyle(ButtonStyle.Link)
                    .setURL('https://truebeast.io'),
            );
            const testCh = await client.channels.fetch('1486021237548257330');
            await testCh.send({
                content: '**Closest we can get to the MEE6 style** — the image layout is identical but the button must sit below (Discord limitation for non-Activity bots):',
                files: [attachment],
                components: [row],
            });
            await message.react('✅');
            return;
        }

        // !vcreq @user — ask someone in a voice room to let you in (same as the panel dropdown)
        if (/^!vcreq\b/i.test(msgContent)) {
            const target = message.mentions.users.first();
            if (!target) {
                const r = await message.reply({ content: 'Tag someone inside the room, like `!vcreq @Tom`.', allowedMentions: { parse: [] } }).catch(() => null);
                cvcAutoDelete(r, 8000);
                cvcAutoDelete(message, 8000);
                return;
            }
            await cvcSendJoinRequest(message.guild, message.member, target.id, (payload) => message.channel.send(payload), message);
            return;
        }

        // !party / ?party — party-react the replied-to message, or the previous message if not a reply
        if (/^[!?]party$/i.test(msgContent)) {
            let target = null;
            if (message.reference?.messageId) {
                target = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
            } else {
                target = (await message.channel.messages.fetch({ limit: 1, before: message.id }).catch(() => null))?.first() ?? null;
            }
            await message.delete().catch(() => {});
            if (target) await partyReact(target);
            return;
        }

        if (msgContent.toLowerCase().startsWith('!!afk')) {
            const voiceChannel = message.member?.voice?.channel;
            if (!voiceChannel) {
                await message.reply('❌ You need to be in a voice channel to go AFK!');
                return;
            }
            const reason = msgContent.slice(5).trim() || 'No reason given';
            const currentNick = message.member.displayName;
            const afkNick = `[AFK] ${currentNick}`.slice(0, 32);
            afkUsers.set(message.author.id, { reason, originalNickname: currentNick, timestamp: Date.now() });
            try { await message.member.setNickname(afkNick); } catch (_) {}
            await message.reply({ embeds: [{ color: 0x22c55e, description: `💤 **${currentNick}** is now AFK: *${reason}*\nI'll announce their return when they send a message.` }] });
            return;
        }

        // Track message count for milestones — skipped if this message triggered spam containment above
        if (!containmentTriggered) await checkMessageMilestone(message);
    }

    // ── Owner DMs — active answering session ─────────────────────────────────
    if (message.channel.type === ChannelType.DM && message.author.id === OWNER_DISCORD_ID) {
        const session = activeSession.get(message.channel.id);
        if (!session) return;

        if (session.state === 'awaiting_answer') {
            const raw = message.content.trim();
            if (['skip', 'cancel', 'drop'].includes(raw.toLowerCase())) {
                activeSession.delete(message.channel.id);
                await message.reply('👍 Dropped — moving on.');
                return;
            }
            const formatted = await reformatAnswer(session.question, raw);
            session.answer  = formatted;
            session.state   = 'awaiting_confirm';
            activeSession.set(message.channel.id, session);
            await message.reply(
                `Got it! Here's what I'll save:\n\n` +
                `**Q:** ${session.question}\n` +
                `**A:** ${formatted}\n\n` +
                `Reply **yes** to confirm or **no** to cancel.`
            );
            return;
        }

        if (session.state === 'awaiting_confirm') {
            const reply = message.content.trim().toLowerCase();
            if (['yes', 'yeah', 'y', 'yep', 'yup', 'confirm'].includes(reply)) {
                try {
                    await saveToKnowledgeBase(session.question, session.answer);
                    console.log(`[BeastBot] KB updated: "${session.question.slice(0, 60)}"`);

                    try {
                        const channel     = await client.channels.fetch(session.channelId);
                        const originalMsg = await channel.messages.fetch(session.messageId);
                        await originalMsg.reply(
                            `<@${session.askerId}> Kiernen got back to you! 👀\n\n` +
                            `**Question:** ${session.question}\n` +
                            `**Answer:** ${session.answer}`
                        );
                        console.log(`[BeastBot] Replied to original message for ${session.askerTag}`);
                    } catch (e) {
                        console.error('[BeastBot] Failed to reply to original message:', e.message);
                    }

                    await message.reply('✅ Saved! I\'ve replied to their message in the channel.');
                } catch (e) {
                    await message.reply(`❌ Failed to save: ${e.message}`);
                }
            } else {
                session.state = 'awaiting_answer';
                session.answer = undefined;
                activeSession.set(message.channel.id, session);
                await message.reply('👍 Cancelled — nothing was saved.\n\n_Go ahead — type your answer again below, or reply **skip** to drop this question._');
                return;
            }
            activeSession.delete(message.channel.id);
            return;
        }

        return;
    }

    // ── Non-owner DMs — forward straight to Kiernen ───────────────────────────
    if (message.channel.type === ChannelType.DM && message.author.id !== OWNER_DISCORD_ID) {
        try {
            const owner           = await client.users.fetch(OWNER_DISCORD_ID);
            const dmChannel        = await owner.createDM();
            const attachmentLinks  = message.attachments?.size
                ? [...message.attachments.values()].map(a => a.url).join('\n')
                : '';
            await dmChannel.send({
                embeds: [{
                    color:       0x5865f2,
                    author:      { name: `${message.author.tag} (${message.author.id})`, icon_url: message.author.displayAvatarURL?.() ?? undefined },
                    title:       '📩 New DM to BeastBot',
                    description: message.content?.trim() || '*(no text — see attachments below)*',
                    fields:      attachmentLinks ? [{ name: 'Attachments', value: attachmentLinks }] : [],
                    timestamp:   new Date().toISOString(),
                }],
            });
            console.log(`[BeastBot] Forwarded DM from ${message.author.tag} to owner`);
        } catch (e) {
            console.error('[BeastBot] Failed to forward DM to owner:', e.message);
        }
        return;
    }

    // ── Owner "remember:" shortcut — teach the bot new facts from anywhere ──────
    if (message.author.id === OWNER_DISCORD_ID) {
        const m = message.content.match(/^(?:remember|note)[:\s]+(.+)/is);
        if (m) {
            const fact = m[1].trim();
            await saveToKnowledgeBase('Note from TrueBeast', fact);
            await message.react('🧠');
            return;
        }
    }

    // ── Support / AI channel messages ─────────────────────────────────────────
    const isSupportChannel = CHANNEL_IDS.includes(message.channelId);
    const isAiChannel      = message.channelId === AI_CHANNEL_ID;
    if (!isSupportChannel && !isAiChannel) return;

    // Feature gate: AI Responses
    if (botFeatures.aiResponses === false) {
        console.log('[BeastBot] AI Responses disabled — skipping');
        return;
    }

    const question = message.content.trim();
    if (!question) return;

    console.log(`[BeastBot] Message from ${message.author.tag}: ${question.slice(0, 80)}`);
    await message.channel.sendTyping();

    let result;
    try {
        const [knowledge, discordContext, steamContext, channelCtx] = await Promise.all([
            fetchKnowledge(),
            fetchDiscordContext(message.guild),
            fetchSteamGames(),
            isAiChannel ? fetchChannelContext(message.channel) : Promise.resolve(null),
        ]);
        const history     = getHistory(message.author.id);
        const userContext = message.guild ? buildUserContext(message.author.id, message.guild) : null;
        result = await askClaude(question, knowledge, discordContext, steamContext, history, userContext, channelCtx);
    } catch (e) {
        console.error('[BeastBot] Error:', e.message);
        result = { known: true, inappropriate: false, response: '⚠️ Something went wrong on my end. Please try again in a moment!' };
    }

    if (result.inappropriate) {
        await message.reply(result.response);
        await notifyMods(message);
        console.log(`[BeastBot] ⚠️  Mod alerted — inappropriate message from ${message.author.tag}`);
        return;
    }

    if (!result.known) {
        console.log(`[BeastBot] Unknown question from ${message.author.tag} — queuing for owner`);
        await saveUnansweredQuestion(question, message.author, message.channel.name, message.channelId, message.id);
    }

    const answer = result.response;
    const chunks = [];
    let remaining = answer;
    while (remaining.length > 1900) {
        const split = remaining.lastIndexOf('\n', 1900);
        const pos   = split > 0 ? split : 1900;
        chunks.push(remaining.slice(0, pos));
        remaining = remaining.slice(pos).trimStart();
    }
    chunks.push(remaining);

    for (const chunk of chunks) {
        await message.reply(chunk);
    }

    // Store this exchange so the next message has context
    appendHistory(message.author.id, question, answer);
});

// ── Reactions give XP ─────────────────────────────────────────────────────────

client.on('messageReactionAdd', async (reaction, user) => {
    if (user.bot) return;
    if (!reaction.message.guild) return;
    if (reaction.partial) {
        try { await reaction.fetch(); } catch { return; }
    }
    const userId = user.id;
    const today = todayStr();

    const emojiKey = reaction.emoji.id
        ? `<:${reaction.emoji.name}:${reaction.emoji.id}>`
        : (reaction.emoji.name || '?');

    // Dedup: one XP credit per user per message per emoji — react/unreact/re-react gives no extra credit
    const creditKey = `${userId}:${reaction.message.id}:${emojiKey}`;
    if (creditedReactions.has(creditKey)) return;

    // Check daily cap before crediting — if at limit, ignore entirely (don't add to creditedReactions
    // so the slot remains available if they free up space by un-reacting something else)
    let rMap = reactionDays.get(userId);
    if (!rMap) { rMap = new Map(); reactionDays.set(userId, rMap); }
    const todayCount = rMap.get(today) ?? 0;
    if (todayCount >= REACTION_XP_DAILY_CAP) return;

    creditedReactions.add(creditKey);
    // Safety valve: if the set grows extremely large, clear it (restarts also clear it naturally)
    if (creditedReactions.size > 100000) creditedReactions.clear();

    // Reaction-specific tracking (reactions do NOT increment messageCounts/messageDays)
    const reactionCount = todayCount + 1;
    rMap.set(today, reactionCount);

    // All-time emoji tally
    let eMap = emojiTally.get(userId);
    if (!eMap) { eMap = new Map(); emojiTally.set(userId, eMap); }
    eMap.set(emojiKey, (eMap.get(emojiKey) ?? 0) + 1);

    // Per-day emoji tally (used for per-period top emoji on profile card)
    let edMap = reactionEmojiDays.get(userId);
    if (!edMap) { edMap = new Map(); reactionEmojiDays.set(userId, edMap); }
    let dayEmojiMap = edMap.get(today);
    if (!dayEmojiMap) { dayEmojiMap = new Map(); edMap.set(today, dayEmojiMap); }
    dayEmojiMap.set(emojiKey, (dayEmojiMap.get(emojiKey) ?? 0) + 1);

    if (reactionCount % 10 === 0 && reaction.message.guild) {
        const member = reaction.message.guild.members.cache.get(userId);
        if (member) assignVoiceRank(member, monthlyActivityScore(userId)).catch(() => {});
    }
});

client.on('messageReactionRemove', async (reaction, user) => {
    if (user.bot) return;
    if (!reaction.message.guild) return;

    const userId   = user.id;
    const emojiKey = reaction.emoji.id
        ? `<:${reaction.emoji.name}:${reaction.emoji.id}>`
        : (reaction.emoji.name || '?');
    const creditKey = `${userId}:${reaction.message.id}:${emojiKey}`;

    // Only undo if this reaction was previously credited
    if (!creditedReactions.has(creditKey)) return;
    creditedReactions.delete(creditKey);

    const today = todayStr();

    // Decrement today's reaction count (clamp at 0)
    const rMap = reactionDays.get(userId);
    if (rMap) {
        const cur = rMap.get(today) ?? 0;
        if (cur <= 1) rMap.delete(today);
        else rMap.set(today, cur - 1);
    }

    // Decrement all-time emoji tally
    const eMap = emojiTally.get(userId);
    if (eMap) {
        const cur = eMap.get(emojiKey) ?? 0;
        if (cur <= 1) eMap.delete(emojiKey);
        else eMap.set(emojiKey, cur - 1);
    }

    // Decrement per-day emoji tally
    const edMap = reactionEmojiDays.get(userId);
    if (edMap) {
        const dayEmojiMap = edMap.get(today);
        if (dayEmojiMap) {
            const cur = dayEmojiMap.get(emojiKey) ?? 0;
            if (cur <= 1) dayEmojiMap.delete(emojiKey);
            else dayEmojiMap.set(emojiKey, cur - 1);
        }
    }

    // Sync rank role so it can drop if score fell below a threshold
    const member = reaction.message.guild.members.cache.get(userId);
    if (member) assignVoiceRank(member, monthlyActivityScore(userId)).catch(() => {});
});

// ── Message delete / edit ─────────────────────────────────────────────────────

// ── Bulk message delete (purge) ───────────────────────────────────────────────
client.on('messageDeleteBulk', async (messages, channel) => {
    if (!channel.guild) return;
    await new Promise(r => setTimeout(r, 500));
    const entry = await getAuditEntry(channel.guild, AuditLogEvent.MessageBulkDelete, channel.id, 6000);
    await sendLog(channel.guild, {
        color: LOG_COLORS.delete,
        description: `🗑️ **${messages.size} messages were bulk deleted** in <#${channel.id}>`,
        fields: entry ? [{ name: 'Deleted by', value: entry.executor?.username || 'Unknown', inline: true }] : [],
        timestamp: new Date().toISOString(),
        footer: { text: `Channel: #${channel.name}` },
    });
});

client.on('messageDelete', async (message) => {
    // Counting channel: if current count deleted, step back
    if (message.channelId === COUNTING_CHANNEL_ID && !message.partial) {
        if (countingBotDeletedIds.has(message.id)) {
            countingBotDeletedIds.delete(message.id);
        } else {
            const num = parseInt(message.content?.trim(), 10);
            if (!isNaN(num) && num === countingState.current) {
                countingState.current = Math.max(0, num - 1);
                countingState.lastUserId = null;
                const note = await message.channel.send(
                    `🗑️ A counting number was deleted. Count adjusted back to **${countingState.current}**. Next: **${countingState.current + 1}**`
                ).catch(() => null);
                if (note) setTimeout(() => note.delete().catch(() => {}), 8000);
            }
        }
    }

    // Logging
    if (!message.guild) return;
    if (message.partial || message.author?.bot) return;
    await new Promise(r => setTimeout(r, 1000)); // brief wait for audit log
    const entry = await getAuditEntry(message.guild, AuditLogEvent.MessageDelete, message.author?.id, 6000);
    const deletedBy = (entry && entry.executor?.id !== message.author?.id)
        ? `Deleted by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}`
        : 'Deleted by: author';
    await sendLog(message.guild, buildLogEmbed({
        color: LOG_COLORS.delete,
        user: message.author,
        description: `🗑️ Message by <@${message.author.id}> **was deleted** in <#${message.channelId}>`,
        fields: [
            { name: 'Content', value: (message.content || '[no text content]').slice(0, 1000) },
            { name: 'Deleted by', value: deletedBy },
        ],
    }));
});

client.on('messageUpdate', async (oldMessage, newMessage) => {
    if (!newMessage.guild) return;
    if (newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return;
    if (newMessage.partial) { try { await newMessage.fetch(); } catch { return; } }
    await sendLog(newMessage.guild, buildLogEmbed({
        color: LOG_COLORS.edit,
        user: newMessage.author,
        description: `✏️ <@${newMessage.author.id}> **edited a message** in <#${newMessage.channelId}>`,
        fields: [
            { name: 'Before', value: (oldMessage.content || '[unknown]').slice(0, 1000) },
            { name: 'After',  value: (newMessage.content || '[empty]').slice(0, 1000) },
            { name: 'Jump to message', value: `[Click here](${newMessage.url})` },
        ],
    }));
});

// ── Member join / leave / ban ─────────────────────────────────────────────────

client.on('guildMemberAdd', async (member) => {
    const user = member.user;
    const ageDays = Math.floor((Date.now() - user.createdTimestamp) / 86400000);
    const ageStr = ageDays < 1 ? 'Today' : ageDays < 7 ? `${ageDays} days ago` :
        ageDays < 30 ? `${Math.floor(ageDays / 7)} weeks ago` :
        ageDays < 365 ? `${Math.floor(ageDays / 30)} months ago` : `${Math.floor(ageDays / 365)} years ago`;
    await sendLog(member.guild, buildLogEmbed({
        color: LOG_COLORS.join, user,
        description: `📥 <@${user.id}> **joined the server**\n**Account creation**\n${ageStr}`,
    }));

    // ── Rapid join surge detection — alert only, never an automatic mass ban ─────
    const nowJoin = Date.now();
    joinTimestamps = joinTimestamps.filter(ts => nowJoin - ts < securityConfig.joinSurgeWindowMs);
    joinTimestamps.push(nowJoin);
    if (joinTimestamps.length >= securityConfig.joinSurgeCount && nowJoin - _lastJoinSurgeAlertAt > securityConfig.joinSurgeWindowMs) {
        _lastJoinSurgeAlertAt = nowJoin;
        if (MOD_CHANNEL_ID) {
            const modCh = await client.channels.fetch(MOD_CHANNEL_ID).catch(() => null);
            if (modCh) {
                await modCh.send({
                    content: MOD_ROLE_ID ? `<@&${MOD_ROLE_ID}>` : undefined,
                    embeds: [{
                        color: 0xFF0000,
                        title: '🚨 Rapid join surge detected',
                        description: `**${joinTimestamps.length} members joined** in the last ${Math.round(securityConfig.joinSurgeWindowMs / 1000)}s.\n\nConsider running \`/security lockdown\` if this looks like a raid. No automatic action has been taken.`,
                        timestamp: new Date().toISOString(),
                    }],
                }).catch(() => {});
            }
        }
    }

    // Restriction survives rejoin — never silently re-grant media unlock to a member with
    // an open security case (see checkMediaUnlockEligibility, called via the message path).

    // Welcome DM — feature-gated
    if (botFeatures.welcomeMessages !== false) {
        try {
            await user.send(
                `👋 **Welcome to TrueBeast's server, ${user.username}!**\n\n` +
                `We're happy to have you here. Feel free to explore the channels, grab some roles, and join the fun!\n\n` +
                `🎮 https://truebeast.io`
            );
            console.log(`[BeastBot] Sent welcome DM to ${user.tag}`);
        } catch (e) {
            // User may have DMs disabled — silently ignore
            console.log(`[BeastBot] Could not send welcome DM to ${user.tag}: ${e.message}`);
        }
    }

    // ── Suspicious account detection on join ──────────────────────────────────
    const accountAgeDays = (Date.now() - user.createdTimestamp) / 86400000;
    const suspiciousFlags = [];

    if (accountAgeDays < 1)      suspiciousFlags.push(`Account created ${Math.floor(accountAgeDays * 24)}h ago`);
    else if (accountAgeDays < 7) suspiciousFlags.push(`Account only ${Math.floor(accountAgeDays)} days old`);
    if (!user.avatar)             suspiciousFlags.push('No profile picture (default avatar)');
    if (/^[a-zA-Z]{0,4}\d{6,}$/.test(user.username)) suspiciousFlags.push('Bot-pattern username');

    // Discord's own signal flags take priority — quarantine immediately regardless of other checks
    const discordSignal = discordSignalReason(member);
    if (discordSignal) {
        setTimeout(() => quarantineUser(member.guild, member, discordSignal).catch(() => {}), 3000);
    } else {
        // Auto-quarantine: brand-new account, OR two or more suspicion flags together
        const shouldQuarantine = accountAgeDays < 1 || suspiciousFlags.length >= 2;
        if (shouldQuarantine) {
            setTimeout(() => quarantineUser(member.guild, member, suspiciousFlags.join('; ')).catch(() => {}), 3000);
        }
    }
});

// ── Security: message edits feed the same cross-channel duplicate-spam trigger ────
client.on('messageUpdate', async (oldMessage, newMessage) => {
    try {
        if (!newMessage.guild || newMessage.author?.bot) return;
        if (SPAM_EXEMPT_CHANNEL_IDS.has(newMessage.channelId)) return;
        const uid = newMessage.author.id;
        if (quarantinedUsers.has(uid) || restrictedMembers.has(uid)) return;
        const normalized = (newMessage.content || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!normalized) return;

        const now = Date.now();
        let dup = dupContentTrack.get(uid) || [];
        dup = dup.filter(m => now - m.ts < securityConfig.dupWindowMs);
        dup.push({ ts: now, channelId: newMessage.channelId, hash: normalized, messageId: newMessage.id });
        dupContentTrack.set(uid, dup);

        const matching = dup.filter(m => m.hash === normalized);
        const distinctChannels = new Set(matching.map(m => m.channelId));
        if (matching.length >= securityConfig.dupMsgCount && distinctChannels.size >= securityConfig.dupChannelCount) {
            dupContentTrack.delete(uid);
            const member = await newMessage.guild.members.fetch(uid).catch(() => null);
            if (member) {
                await applySecurityRestriction(member,
                    `Cross-channel duplicate spam (via edits): ${matching.length} identical messages across ${distinctChannels.size} channels`,
                    { triggerSource: 'auto' });
            }
        }
    } catch (e) {
        console.error('[Security] messageUpdate handler failed:', e.message);
    }
});

// ── Security: AutoMod hits — log exactly what was said, then quarantine ─────────
// Discord's own AutoMod log only shows the rule name, so we capture the blocked content here.
const AUTOMOD_TRIGGER_NAMES = { 1: 'Keyword', 3: 'Spam', 4: 'Keyword preset', 5: 'Mention spam', 6: 'Member profile' };
const automodCodeBlock = (text, max = 1000) => {
    const t = String(text || '').replace(/`/g, 'ˋ');
    return '```\n' + (t.length > max ? t.slice(0, max) + '…' : t || '(empty)') + '\n```';
};

client.on('autoModerationActionExecution', async (execution) => {
    try {
        // Only message-level actions: BlockMessage (1) or SendAlertMessage (2). Profile blocks (4)
        // are already covered by the quarantined-username/bio checks.
        const actionType = execution.action?.type;
        if (actionType !== 1 && actionType !== 2) return;
        const userId = execution.userId;
        const guild  = execution.guild;
        if (!userId || !guild) return;

        // A rule with both Block + Alert fires twice for one message — handle it once.
        const now = Date.now();
        for (const [k, ts] of automodSeen) if (now - ts > 15_000) automodSeen.delete(k);
        const key = `${userId}:${execution.ruleId}:${execution.content}`;
        if (automodSeen.has(key)) return;
        automodSeen.set(key, now);

        const rule   = execution.autoModerationRule || await guild.autoModerationRules.fetch(execution.ruleId).catch(() => null);
        const member = await guild.members.fetch(userId).catch(() => null);
        const user   = member?.user || await client.users.fetch(userId).catch(() => null)
            || { id: userId, tag: userId, username: userId, displayAvatarURL: () => '' };
        const ruleName    = rule?.name || 'Unknown rule';
        const triggerName = AUTOMOD_TRIGGER_NAMES[execution.ruleTriggerType] || `Type ${execution.ruleTriggerType}`;
        const channelRef  = execution.channelId ? `<#${execution.channelId}>` : 'unknown channel';
        const matched     = execution.matchedKeyword || execution.matchedContent || null;

        const fields = [
            { name: 'Rule',    value: `${ruleName} (${triggerName})`, inline: true },
            { name: 'Channel', value: channelRef, inline: true },
            ...(matched ? [{ name: 'Matched', value: `\`${String(matched).replace(/`/g, 'ˋ').slice(0, 200)}\``, inline: true }] : []),
            { name: 'Message', value: automodCodeBlock(execution.content) },
        ];

        console.log(`[Security] AutoMod hit: ${user.tag || userId} in ${execution.channelId} — rule "${ruleName}" matched "${matched}" — content: ${String(execution.content || '').slice(0, 300)}`);
        await sendLog(guild, buildLogEmbed({
            color: 0xFF0000, user,
            description: `🛡️ **AutoMod blocked a message** from <@${userId}> in ${channelRef}`,
            fields,
        }));

        // Quarantine on the first hit — mods and the owner are logged but never quarantined.
        if (!member || member.user.bot) return;
        if (userId === OWNER_DISCORD_ID || member.roles.cache.has(MOD_ROLE_ID)) return;
        if (quarantinedUsers.has(userId)) return;

        const userNotice =
            `Hello <@${userId}>. You've been **quarantined** because AutoMod blocked a message you sent in ${channelRef}.\n` +
            `**Rule:** ${ruleName}${matched ? `\n**Flagged:** \`${String(matched).replace(/`/g, 'ˋ').slice(0, 200)}\`` : ''}\n` +
            `**Your message:**\n${automodCodeBlock(execution.content, 1200)}\n` +
            `Reply here to let the mods know what happened. A moderator will review it and restore your access. ` +
            `If you don't reply within 48 hours you'll be removed from the server.`;

        await quarantineUser(guild, member, `AutoMod: blocked message (rule "${ruleName}")`, null, { userNotice, fields });
    } catch (e) {
        console.error('[Security] autoModerationActionExecution handler failed:', e.message);
    }
});

client.on('guildMemberRemove', async (member) => {
    const user = member.user;
    await new Promise(r => setTimeout(r, 1000));
    const banEntry  = await getAuditEntry(member.guild, AuditLogEvent.MemberBanAdd,  user.id, 6000);
    if (banEntry) return; // guildBanAdd will log this
    const kickEntry = await getAuditEntry(member.guild, AuditLogEvent.MemberKick, user.id, 6000);
    if (kickEntry) {
        const reason = kickEntry.reason || 'No reason provided';
        await sendLog(member.guild, buildLogEmbed({
            color: LOG_COLORS.kick, user,
            description: `👢 <@${user.id}> **was kicked**\nReason: ${reason}`,
            footerExtra: `Kicked by: ${kickEntry.executor?.tag || kickEntry.executor?.username || 'Unknown'}`,
        }));
    } else {
        await sendLog(member.guild, buildLogEmbed({
            color: LOG_COLORS.leave, user,
            description: `📤 <@${user.id}> **left the server**`,
        }));
    }
});

client.on('guildBanAdd', async (ban) => {
    const user = ban.user;
    await new Promise(r => setTimeout(r, 500));
    const entry = await getAuditEntry(ban.guild, AuditLogEvent.MemberBanAdd, user.id, 6000);
    const reason = ban.reason || entry?.reason || 'No reason provided';
    await sendLog(ban.guild, buildLogEmbed({
        color: LOG_COLORS.ban, user,
        description: `🔨 <@${user.id}> **was banned**\nReason: ${reason}`,
        footerExtra: entry ? `Banned by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` : '',
    }));
});

client.on('guildBanRemove', async (ban) => {
    const user = ban.user;
    await new Promise(r => setTimeout(r, 500));
    const entry = await getAuditEntry(ban.guild, AuditLogEvent.MemberBanRemove, user.id, 6000);
    await sendLog(ban.guild, buildLogEmbed({
        color: LOG_COLORS.join, user,
        description: `✅ <@${user.id}> **was unbanned**`,
        footerExtra: entry ? `Unbanned by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` : '',
    }));
});

// ── Avatar change ─────────────────────────────────────────────────────────────

client.on('userUpdate', async (oldUser, newUser) => {
    if (oldUser.avatar === newUser.avatar) return;
    const guild = client.guilds.cache.first();
    if (!guild) return;
    const oldUrl = oldUser.displayAvatarURL({ size: 256, extension: 'png' });
    const newUrl = newUser.displayAvatarURL({ size: 256, extension: 'png' });
    await sendLog(guild, {
        color: LOG_COLORS.nick,
        author: { name: newUser.username, icon_url: newUrl },
        description: `🖼️ <@${newUser.id}> **updated their avatar**`,
        thumbnail: { url: newUrl },
        image: oldUrl ? { url: oldUrl } : undefined,
        timestamp: new Date().toISOString(),
        footer: { text: `ID: ${newUser.id}` },
    });
});

// ── Role events ───────────────────────────────────────────────────────────────

client.on('roleCreate', async (role) => {
    const entry = await getAuditEntry(role.guild, AuditLogEvent.RoleCreate, role.id, 8000);
    await sendLog(role.guild, {
        color: LOG_COLORS.role,
        description: `🎭 Role **${role.name}** was **created**`,
        fields: [{ name: 'Role ID', value: role.id, inline: true }],
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Created by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('roleUpdate', async (oldRole, newRole) => {
    const changes = [];
    if (oldRole.name !== newRole.name) changes.push({ name: 'Name', value: `${oldRole.name} → ${newRole.name}` });
    if (oldRole.color !== newRole.color) changes.push({ name: 'Color', value: `#${oldRole.color.toString(16).padStart(6,'0')} → #${newRole.color.toString(16).padStart(6,'0')}` });
    if (oldRole.hoist !== newRole.hoist) changes.push({ name: 'Hoisted', value: `${oldRole.hoist} → ${newRole.hoist}` });
    if (oldRole.mentionable !== newRole.mentionable) changes.push({ name: 'Mentionable', value: `${oldRole.mentionable} → ${newRole.mentionable}` });
    if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
        const added   = newRole.permissions.remove(oldRole.permissions).toArray();
        const removed = oldRole.permissions.remove(newRole.permissions).toArray();
        const parts = [];
        if (added.length)   parts.push(`Added: ${added.join(', ')}`);
        if (removed.length) parts.push(`Removed: ${removed.join(', ')}`);
        if (parts.length) changes.push({ name: 'Permissions', value: parts.join('\n').slice(0, 1024) });
    }
    if (!changes.length) return;
    const entry = await getAuditEntry(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id, 8000);
    await sendLog(newRole.guild, {
        color: LOG_COLORS.role,
        description: `🎭 Role **${newRole.name}** was **updated**`,
        fields: changes,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Updated by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('roleDelete', async (role) => {
    const entry = await getAuditEntry(role.guild, AuditLogEvent.RoleDelete, role.id, 8000);
    await sendLog(role.guild, {
        color: LOG_COLORS.role,
        description: `🎭 Role **${role.name}** was **deleted**`,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Deleted by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

// ── Channel events ────────────────────────────────────────────────────────────

client.on('channelCreate', async (channel) => {
    if (!channel.guild) return;
    const entry = await getAuditEntry(channel.guild, AuditLogEvent.ChannelCreate, channel.id, 8000);
    await sendLog(channel.guild, {
        color: LOG_COLORS.info,
        description: `📁 Channel **#${channel.name}** was **created**`,
        fields: [
            { name: 'Type',     value: channel.type.toString(), inline: true },
            { name: 'Category', value: channel.parent?.name || 'None', inline: true },
        ],
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Created by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('channelUpdate', async (oldChannel, newChannel) => {
    if (!newChannel.guild) return;
    const changes = [];
    if (oldChannel.name !== newChannel.name) changes.push({ name: 'Name', value: `${oldChannel.name} → ${newChannel.name}` });
    if (oldChannel.topic !== newChannel.topic) changes.push({ name: 'Topic', value: `${(oldChannel.topic || 'none').slice(0,200)} → ${(newChannel.topic || 'none').slice(0,200)}` });
    if (oldChannel.nsfw !== newChannel.nsfw) changes.push({ name: 'NSFW', value: `${oldChannel.nsfw} → ${newChannel.nsfw}` });
    if (oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser) changes.push({ name: 'Slowmode', value: `${oldChannel.rateLimitPerUser ?? 0}s → ${newChannel.rateLimitPerUser ?? 0}s` });
    if (oldChannel.bitrate !== newChannel.bitrate) changes.push({ name: 'Bitrate', value: `${oldChannel.bitrate} → ${newChannel.bitrate}` });
    if (oldChannel.userLimit !== newChannel.userLimit) changes.push({ name: 'User Limit', value: `${oldChannel.userLimit ?? 0} → ${newChannel.userLimit ?? 0}` });
    const oldPerms = oldChannel.permissionOverwrites?.cache;
    const newPerms = newChannel.permissionOverwrites?.cache;
    if (oldPerms && newPerms) {
        const allIds = new Set([...oldPerms.keys(), ...newPerms.keys()]);
        for (const id of allIds) {
            const oldO = oldPerms.get(id);
            const newO = newPerms.get(id);
            const label = newChannel.guild?.roles.cache.get(id)?.name || newChannel.guild?.members.cache.get(id)?.displayName || id;
            if (!oldO && newO) changes.push({ name: 'Perms Added', value: `Overwrite added for **${label}**` });
            else if (oldO && !newO) changes.push({ name: 'Perms Removed', value: `Overwrite removed for **${label}**` });
            else if (oldO && newO && (oldO.allow.bitfield !== newO.allow.bitfield || oldO.deny.bitfield !== newO.deny.bitfield)) changes.push({ name: 'Perms Changed', value: `Overwrite updated for **${label}**` });
        }
    }
    if (!changes.length) return;
    const entry = await getAuditEntry(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id, 8000);
    await sendLog(newChannel.guild, {
        color: LOG_COLORS.info,
        description: `📁 Channel **#${newChannel.name}** was **updated**`,
        fields: changes,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Updated by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('channelDelete', async (channel) => {
    if (!channel.guild) return;
    handleSessionChannelDelete(channel).catch(e => console.error('[Sessions] channel delete cleanup failed:', e.message));
    const entry = await getAuditEntry(channel.guild, AuditLogEvent.ChannelDelete, channel.id, 8000);
    await sendLog(channel.guild, {
        color: LOG_COLORS.info,
        description: `📁 Channel **#${channel.name}** was **deleted**`,
        fields: [{ name: 'Category', value: channel.parent?.name || 'None', inline: true }],
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Deleted by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

// Voice channel status ("Set a Status") comes as a raw gateway dispatch — not a discord.js event
client.on('raw', async (packet) => {
    if (packet.t !== 'VOICE_CHANNEL_STATUS_UPDATE') return;
    const data = packet.d;
    console.log(`[BeastBot] 🎙️ VOICE_CHANNEL_STATUS_UPDATE: channel=${data.id} guild=${data.guild_id} status="${data.status ?? ''}"`);
    try {
        const guild = client.guilds.cache.get(data.guild_id);
        if (!guild) return;
        const channel = guild.channels.cache.get(data.id);
        const channelName = channel?.name || `<#${data.id}>`;
        const newStatus = data.status || '';
        const entry = await getAuditEntry(guild, AuditLogEvent.ChannelUpdate, data.id, 5000);
        await sendLog(guild, {
            color: LOG_COLORS.info,
            description: `🎙️ Voice channel **${channelName}** status was **${newStatus ? 'updated' : 'cleared'}**`,
            fields: [{ name: 'Status', value: newStatus || '*(cleared)*' }],
            timestamp: new Date().toISOString(),
            footer: entry ? { text: `By: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
        });
    } catch (e) {
        console.error('[BeastBot] VOICE_CHANNEL_STATUS_UPDATE log failed:', e.message);
    }
});

// ── Thread events ─────────────────────────────────────────────────────────────

client.on('threadCreate', async (thread) => {
    if (!thread.guild) return;
    await sendLog(thread.guild, {
        color: LOG_COLORS.info,
        description: `🧵 Thread **${thread.name}** was **created** in <#${thread.parentId}>`,
        fields: [
            { name: 'Type', value: thread.type.toString(), inline: true },
            { name: 'Auto-Archive', value: `${thread.autoArchiveDuration}m`, inline: true },
        ],
        timestamp: new Date().toISOString(),
        footer: { text: `Thread ID: ${thread.id}` },
    });
});

client.on('threadDelete', async (thread) => {
    if (!thread.guild) return;
    await sendLog(thread.guild, {
        color: LOG_COLORS.delete,
        description: `🧵 Thread **${thread.name}** was **deleted** (was in <#${thread.parentId}>)`,
        timestamp: new Date().toISOString(),
        footer: { text: `Thread ID: ${thread.id}` },
    });
});

client.on('threadUpdate', async (oldThread, newThread) => {
    if (!newThread.guild) return;
    const changes = [];
    if (oldThread.name !== newThread.name) changes.push({ name: 'Name', value: `${oldThread.name} → ${newThread.name}`, inline: true });
    if (!oldThread.archived && newThread.archived) changes.push({ name: 'Archived', value: 'Thread was archived', inline: true });
    if (oldThread.archived && !newThread.archived) changes.push({ name: 'Unarchived', value: 'Thread was unarchived', inline: true });
    if (!oldThread.locked && newThread.locked) changes.push({ name: 'Locked', value: 'Thread was locked', inline: true });
    if (oldThread.locked && !newThread.locked) changes.push({ name: 'Unlocked', value: 'Thread was unlocked', inline: true });
    if (!changes.length) return;
    await sendLog(newThread.guild, {
        color: LOG_COLORS.info,
        description: `🧵 Thread **${newThread.name}** was **updated**`,
        fields: changes,
        timestamp: new Date().toISOString(),
        footer: { text: `Thread ID: ${newThread.id}` },
    });
});

// ── Emoji events ──────────────────────────────────────────────────────────────

client.on('emojiCreate', async (emoji) => {
    const entry = await getAuditEntry(emoji.guild, AuditLogEvent.EmojiCreate, emoji.id, 8000);
    await sendLog(emoji.guild, {
        color: LOG_COLORS.server,
        description: `😀 Emoji **:${emoji.name}:** was **added**`,
        thumbnail: emoji.url ? { url: emoji.url } : undefined,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Added by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('emojiUpdate', async (oldEmoji, newEmoji) => {
    if (oldEmoji.name === newEmoji.name) return;
    const entry = await getAuditEntry(newEmoji.guild, AuditLogEvent.EmojiUpdate, newEmoji.id, 8000);
    await sendLog(newEmoji.guild, {
        color: LOG_COLORS.server,
        description: `😀 Emoji **:${oldEmoji.name}:** was **renamed** to **:${newEmoji.name}:**`,
        thumbnail: newEmoji.url ? { url: newEmoji.url } : undefined,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Renamed by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('emojiDelete', async (emoji) => {
    const entry = await getAuditEntry(emoji.guild, AuditLogEvent.EmojiDelete, emoji.id, 8000);
    await sendLog(emoji.guild, {
        color: LOG_COLORS.server,
        description: `😀 Emoji **:${emoji.name}:** was **removed**`,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Removed by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

// ── Sticker events ────────────────────────────────────────────────────────────

client.on('stickerCreate', async (sticker) => {
    const entry = await getAuditEntry(sticker.guild, AuditLogEvent.StickerCreate, sticker.id, 8000);
    await sendLog(sticker.guild, {
        color: LOG_COLORS.server,
        description: `🎫 Sticker **${sticker.name}** was **added**`,
        thumbnail: sticker.url ? { url: sticker.url } : undefined,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Added by: ${entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('stickerUpdate', async (oldSticker, newSticker) => {
    if (oldSticker.name === newSticker.name && oldSticker.description === newSticker.description) return;
    const entry = await getAuditEntry(newSticker.guild, AuditLogEvent.StickerUpdate, newSticker.id, 8000);
    const changes = [];
    if (oldSticker.name !== newSticker.name) changes.push({ name: 'Name', value: `${oldSticker.name} → ${newSticker.name}`, inline: true });
    if (oldSticker.description !== newSticker.description) changes.push({ name: 'Description', value: `${oldSticker.description || 'none'} → ${newSticker.description || 'none'}`, inline: true });
    await sendLog(newSticker.guild, {
        color: LOG_COLORS.server,
        description: `🎫 Sticker **${newSticker.name}** was **updated**`,
        fields: changes,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Updated by: ${entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

client.on('stickerDelete', async (sticker) => {
    const entry = await getAuditEntry(sticker.guild, AuditLogEvent.StickerDelete, sticker.id, 8000);
    await sendLog(sticker.guild, {
        color: LOG_COLORS.server,
        description: `🎫 Sticker **${sticker.name}** was **removed**`,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Removed by: ${entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

// ── Server update ─────────────────────────────────────────────────────────────

client.on('guildUpdate', async (oldGuild, newGuild) => {
    const changes = [];
    if (oldGuild.name !== newGuild.name) changes.push({ name: 'Name', value: `${oldGuild.name} → ${newGuild.name}` });
    if (oldGuild.icon !== newGuild.icon) changes.push({ name: 'Icon', value: 'Icon was updated' });
    if (oldGuild.description !== newGuild.description) changes.push({ name: 'Description', value: `${oldGuild.description || 'none'} → ${newGuild.description || 'none'}` });
    if (oldGuild.verificationLevel !== newGuild.verificationLevel) changes.push({ name: 'Verification Level', value: `${oldGuild.verificationLevel} → ${newGuild.verificationLevel}` });
    if (oldGuild.explicitContentFilter !== newGuild.explicitContentFilter) changes.push({ name: 'Content Filter', value: `${oldGuild.explicitContentFilter} → ${newGuild.explicitContentFilter}` });
    if (oldGuild.defaultMessageNotifications !== newGuild.defaultMessageNotifications) changes.push({ name: 'Default Notifications', value: `${oldGuild.defaultMessageNotifications} → ${newGuild.defaultMessageNotifications}` });
    if (oldGuild.afkChannelId !== newGuild.afkChannelId) changes.push({ name: 'AFK Channel', value: `${oldGuild.afkChannelId || 'none'} → ${newGuild.afkChannelId || 'none'}` });
    if (oldGuild.systemChannelId !== newGuild.systemChannelId) changes.push({ name: 'System Channel', value: `${oldGuild.systemChannelId || 'none'} → ${newGuild.systemChannelId || 'none'}` });
    if (oldGuild.afkTimeout !== newGuild.afkTimeout) changes.push({ name: 'AFK Timeout', value: `${oldGuild.afkTimeout}s → ${newGuild.afkTimeout}s` });
    if (!changes.length) return;
    const entry = await getAuditEntry(newGuild, AuditLogEvent.GuildUpdate, null, 8000);
    await sendLog(newGuild, {
        color: LOG_COLORS.server,
        description: '🏠 **Server settings were updated**',
        fields: changes,
        timestamp: new Date().toISOString(),
        footer: entry ? { text: `Updated by: ${entry.executor?.tag || entry.executor?.username || 'Unknown'}` } : undefined,
    });
});

// ── Webhook updates ───────────────────────────────────────────────────────────

client.on('webhooksUpdate', async (channel) => {
    if (!channel.guild) return;
    await sendLog(channel.guild, {
        color: LOG_COLORS.warn,
        description: `🔗 **Webhooks were updated** in <#${channel.id}>`,
        timestamp: new Date().toISOString(),
        footer: { text: `Channel: #${channel.name}` },
    });
});

// ── Invite events ─────────────────────────────────────────────────────────────

client.on('inviteCreate', async (invite) => {
    if (!invite.guild) return;
    const fields = [
        { name: 'Code', value: invite.code, inline: true },
        { name: 'Channel', value: `<#${invite.channelId}>`, inline: true },
        { name: 'Max Uses', value: invite.maxUses ? invite.maxUses.toString() : '∞', inline: true },
    ];
    if (invite.maxAge) fields.push({ name: 'Expires', value: `${invite.maxAge / 3600}h`, inline: true });
    await sendLog(invite.guild, buildLogEmbed({
        color: LOG_COLORS.info,
        user: invite.inviter,
        description: `✉️ <@${invite.inviter?.id}> **created an invite** \`${invite.code}\``,
        fields,
    }));
});

client.on('inviteDelete', async (invite) => {
    if (!invite.guild) return;
    await sendLog(invite.guild, {
        color: LOG_COLORS.leave,
        description: `✉️ Invite \`${invite.code}\` was **deleted** (pointed to <#${invite.channelId}>)`,
        timestamp: new Date().toISOString(),
    });
});

// ── Scheduled event events ────────────────────────────────────────────────────

client.on('guildScheduledEventCreate', async (event) => {
    await sendLog(event.guild, {
        color: LOG_COLORS.server,
        description: `📅 Scheduled event **${event.name}** was **created**`,
        fields: [
            { name: 'Starts', value: event.scheduledStartAt ? `<t:${Math.floor(event.scheduledStartAt.getTime()/1000)}:F>` : 'Unknown', inline: true },
            { name: 'Location', value: event.entityMetadata?.location || event.channel?.name || 'Unknown', inline: true },
        ],
        timestamp: new Date().toISOString(),
        footer: event.creator ? { text: `Created by: ${event.creator.username}` } : undefined,
    });
});

client.on('guildScheduledEventUpdate', async (oldEvent, newEvent) => {
    if (!newEvent) return;
    const changes = [];
    if (oldEvent?.name !== newEvent.name) changes.push({ name: 'Name', value: `${oldEvent?.name} → ${newEvent.name}`, inline: true });
    if (oldEvent?.status !== newEvent.status) changes.push({ name: 'Status', value: `${oldEvent?.status} → ${newEvent.status}`, inline: true });
    if (!changes.length) return;
    await sendLog(newEvent.guild, {
        color: LOG_COLORS.server,
        description: `📅 Scheduled event **${newEvent.name}** was **updated**`,
        fields: changes,
        timestamp: new Date().toISOString(),
    });
});

client.on('guildScheduledEventDelete', async (event) => {
    await sendLog(event.guild, {
        color: LOG_COLORS.delete,
        description: `📅 Scheduled event **${event.name}** was **deleted**`,
        timestamp: new Date().toISOString(),
    });
});

// ── Integration events (bots added/removed) ───────────────────────────────────

client.on('integrationCreate', async (integration) => {
    await sendLog(integration.guild, {
        color: LOG_COLORS.warn,
        description: `🤖 Integration **${integration.name}** was **added** (${integration.type})`,
        timestamp: new Date().toISOString(),
        footer: integration.user ? { text: `Added by: ${integration.user.username}` } : undefined,
    });
});

client.on('integrationDelete', async (integration) => {
    await sendLog(integration.guild, {
        color: LOG_COLORS.delete,
        description: `🤖 Integration **${integration.name}** was **removed** (${integration.type})`,
        timestamp: new Date().toISOString(),
        footer: integration.user ? { text: `Removed by: ${integration.user.username}` } : undefined,
    });
});

client.on('error', (err) => console.error('[BeastBot] Client error:', err.message));

// On shutdown: credit voice sessions, save Discord backup, save Firestore snapshot
async function flushBeforeExit() {
    console.log('[BeastBot] Flushing state before shutdown...');
    // First, so live recordings are safely on disk well inside the 30s kill timeout
    await flushRecorder().catch(e => console.error('[Recorder] Shutdown flush failed:', e.message));
    await require('./puzzles').flushPuzzles().catch(e => console.error('[Puzzles] Shutdown save failed:', e.message));
    // Credit any remaining voice time into in-memory before snapshot
    for (const [uid] of voiceStartTimes) creditVoiceTime(uid);
    // Save to Discord backup channel only — do NOT write Firestore on shutdown.
    // Firestore is written once daily by saveFirestoreDaily() during normal operation.
    // Writing on shutdown was causing deploys to overwrite recovery data.
    await saveDiscordBackup().catch(e => console.error('[BeastBot] Shutdown Discord backup failed:', e.message));
    // Streaks have their own Firestore mirror doc (guarded until loaded), safe to write on shutdown
    await saveStreakMirror().catch(e => console.error('[Streaks] Shutdown mirror save failed:', e.message));
    // Casino balances live in their own doc (guarded until loaded)
    await flushCasino().catch(e => console.error('[Casino] Shutdown save failed:', e.message));
    await flushSessions().catch(e => console.error('[Sessions] Shutdown save failed:', e.message));
    await flushVcPing().catch(e => console.error('[VcPing] Shutdown save failed:', e.message));
    console.log('[BeastBot] Flush complete');
}

for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, async () => {
        await flushBeforeExit();
        process.exit(0);
    });
}

client.login(TOKEN);
