import fs from 'node:fs';
import path from 'node:path';
import { KPOP_JPOP_ARCHIVE_TRACKS, type CuratedArchiveMediaTrack } from './musicCatalogs.ts';

export type AsianMusicGenre = 'kpop' | 'jpop';

export interface VerifiedMusicTrack extends CuratedArchiveMediaTrack {
  genre: AsianMusicGenre;
  artistKey: string;
  width?: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const KPOP_JPOP_CACHE_FILE = path.join(DATA_DIR, 'animax-kpop-jpop.json');
const MAX_HARVESTED_TRACKS = 15000;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// Hard exclusion list: Western/non-Asian artists, non-MV clips, vertical/shorts/fancams, ASMR, reactions, ads, gaming, covers, HEVC TV rips
const NON_ASIAN_OR_NON_MV_RE =
  /(?:ariana\s*grande|the\s*weeknd|selena\s*gomez|amin[eé]|young\s*thug|bbno\$|sam\s*fischer|xxxtentacion|kottonmouth|clean\s*bandit|zara\s*larsson|j\s*balvin|willy\s*william|justin\s*bieber|luis\s*fonsi|daddy\s*yankee|shakira|maluma|becky\s*g|chainsmokers|phoebe\s*ryan|lil\s*dicky|chris\s*brown|camila\s*cabello|dababy|the\s*killers|lisa\s*mitchell|lisa\s*marie|lisa\s*gaming|georgia\s*fair|boy\s*and\s*bear|04\s*ween|pass\s*the\s*bong|scuare|fyke\b|ghost\s*-|coldplay|anitta|rema\b|doja\s*cat|raye\b|the\s*doe\s*band|feebee|densetsu\.exe|i['’]?m\s*so\s*disney|mirror['’]?s\s*edge|forbes\s*library|jenny\s*jenkins|tv\s*dajto|reklamy|teleshopping|99\s*red\s*balloons|sanfara|bourgondea|little\s*psy|kelvin\s*chen|pla\s*airborne|baby\s*dolls|abs-?cbn|computerphile|tifa\b|resident\s*evil|bnk48|\bxg\b|obb\s*-\s*mona\s*lisa|roblox|glmv\b|gacha|asmr\b|fancam|직캠|facecam|세로|\bvertical\b|9[:x]16|\bshorts\b|#shorts|tiktok|reels\b|dance\s*practice|choreography\s*practice|\bmirrored\b|teaser\b|trailer\b|behind\s*the\s*scenes|making\s*(?:film|of)|shooting\s*sketch|photocard|music\s*bank|m!?\s*countdown|inkigayo|music\s*core|ending\s*cut|interview|react(?:ion|ing)|unboxing|\bvlog\b|podcast|radio\s*show|karaoke|color\s*coded|lyrics?\s*video|piano\s*solo|nightcore|slowed\s*\+?\s*reverb|8d\s*audio|\bfmv\b|\bamv\b|\bgmv\b|trot\s*ver|트로트|시구|live\s*clip|acoustic\s*ver\.\s*live|tribute\b|sesame\s*street|moses\s*sumney|what\s*you\s*say\?\s*》|2025蛇年新年歌|curtis\s*lawrence|cover\s*by|vocaloid\s*cover|synthesizer\s*v|ai\s*cover|翻唱|自制|montage\s*pv|\bhevc\b|h\.?265|紅白歌合戦|nhk\s*bsp|녹화병)/i;

// Known mixed/multi-artist compilation show titles where showTitle cannot vouch for individual files
const MIXED_DUMP_SHOW_RE =
  /(?:various\s*music|exo-?k.*overdose|everglow.*bon\s*bon|girl\s*groups?\s*mv|kpop\s*ulit|not\s*my\s*videos|bts\s*mv\b|live\s*broadcast|drop\s*pop\s*candy)/i;

const KPOP_ARTIST_RULES: Array<{ name: string; re: RegExp }> = [
  { name: 'BTS', re: /(?:\bbts\b|bangtan|방탄소년단|jung\s*kook|jungkook|정국|jimin|지민|agust\s*d|j-hope|jhope|진\s*\(jin\)|\bjin\b\s*['‘"a-z]|v\s+['‘"]?winter\s*ahead|tablo\s*x\s*rm|\brm\b\s*[-–—'‘])/i },
  { name: 'BIGBANG', re: /(?:\bbig\s*bang\b|빅뱅|g-dragon|gd\s*x\s*taeyang|taeyang|태양)/i },
  { name: 'BLACKPINK', re: /(?:\bblack\s*pink\b|블랙핑크|lalisa|lisa\s*[-–—]\s*lalisa|jisoo|지수|jennie|제니|ros[eé]\b)/i },
  { name: 'TWICE', re: /(?:\btwice\b|트와이스|misamo|nayeon|나연|jihyo|지효|candy\s*pop.*music\s*video|breakthrough.*lip\s*sync|fake\s*&\s*true.*truth\s*game|better.*lip\s*sync)/i },
  { name: 'EXO', re: /(?:\bexo(?:-?[km])?\b|엑소|baekhyun|백현|\bkai\b\s*['‘"a-z]|d\.o\.|chanyeol|sehun|suho)/i },
  { name: 'Stray Kids', re: /(?:stray\s*kids|스트레이\s*키즈)/i },
  { name: 'SEVENTEEN', re: /(?:\bseventeen\b|세븐틴|부석순|\bbss\b)/i },
  { name: 'NewJeans', re: /(?:new\s*jeans|뉴진스|'attention'\s*official\s*mv)/i },
  { name: 'aespa', re: /(?:\baespa\b|에스파)/i },
  { name: 'Red Velvet', re: /(?:red\s*velvet|레드벨벳|irene\s*&\s*seulgi|seulgi|wendy\b)/i },
  { name: 'ITZY', re: /(?:\bitzy\b|있지)/i },
  { name: 'IU', re: /(?:아이유|\biu\b\s*(?:\(아이유\)|[-–—'‘"]|\b(?:bbibbi|blueming|lilac|celebrity|pallete|palette|eight|strawberry\s*moon|coin|love\s*wins|epilogue|holssi|shopper)\b)|\[mv\]\s*iu\b)/i },
  { name: 'PSY', re: /(?:\bpsy\b|싸이|gangnam\s*style)/i },
  { name: 'NCT', re: /(?:\bnct\s*(?:127|dream|u|wish|dojaejung|lab)?\b|엔시티|taeyong|ten\s*['"]birthday)/i },
  { name: 'IVE', re: /(?:\bive\b\s*['‘"(-]|아이브|\bive\b.*official\s*mv)/i },
  { name: 'LE SSERAFIM', re: /(?:le\s*sserafim|르세라핌)/i },
  { name: '(G)I-DLE', re: /(?:\(?g\)?i-dle|gidle|여자\)?아이들|soyeon|yuqi|minnie|miyeon)/i },
  { name: 'ENHYPEN', re: /(?:\benhypen\b|엔하이픈)/i },
  { name: 'TXT', re: /(?:\btxt\b|tomorrow\s*x\s*together|투모로우바이투게더)/i },
  { name: 'SHINee', re: /(?:\bshinee\b|샤이니|taemin|태민|jonghyun|key\s*[-–—])/i },
  { name: "Girls' Generation", re: /(?:girls['’]?\s*generation|\bsnsd\b|소녀시대|少女時代|taeyeon|태연)/i },
  { name: '2NE1', re: /(?:\b2ne1\b|투애니원|\bcl\b\s*(?:\(2ne1\)|[-–—]\s*(?:i\s*quit|all\s*in|hello\s*bitches|lifted)))/i },
  { name: 'Super Junior', re: /(?:super\s*junior|슈퍼주니어)/i },
  { name: 'GOT7', re: /(?:\bgot7\b|갓세븐|jackson\s*wang|bambam)/i },
  { name: 'MONSTA X', re: /(?:monsta\s*x|몬스타엑스|wonho)/i },
  { name: 'ATEEZ', re: /(?:\bateez\b|에이티즈)/i },
  { name: 'BABYMONSTER', re: /(?:babymonster|baby\s*monster|베이비몬스터)/i },
  { name: 'ILLIT', re: /(?:\billit\b|아일릿)/i },
  { name: 'TREASURE', re: /(?:\btreasure\b\s*[-–—'‘"(]|트레저|treasure\s*[-–—]\s*(?:king\s*kong|jikjin|darari|boy|hello|bona))/i },
  { name: 'MAMAMOO', re: /(?:mamamoo|마마무|hwasa|화사|solar\b|moonbyul|wheein)/i },
  { name: 'LOONA', re: /(?:\bloona\b|이달의\s*소녀|\bhi\s*high\b|let\s*me\s*in\s*\[haseul\]|\bvivId\b.*loona|chuu\b|artms|loossemble)/i },
  { name: 'EVERGLOW', re: /(?:everglow|에버글로우)/i },
  { name: 'GFRIEND', re: /(?:\bgfriend\b|여자친구|viviz)/i },
  { name: 'KARA', re: /(?:\bkara\b\s*[-–—'‘"(]|카라)/i },
  { name: 'T-ARA', re: /(?:\bt-ara\b|티아라)/i },
  { name: 'Wonder Girls', re: /(?:wonder\s*girls|원더걸스|sunmi|선미)/i },
  { name: 'SISTAR', re: /(?:\bsistar\b|씨스타|hyolyn)/i },
  { name: 'Apink', re: /(?:\bapink\b|에이핑크)/i },
  { name: 'INFINITE', re: /(?:\binfinite\b|\binfinte\b\s*[-–—]\s*24\s*hours|인피니트)/i },
  { name: 'PENTAGON', re: /(?:\bpentagon\b|펜타곤)/i },
  { name: 'iKON', re: /(?:\bikon\b|아이콘)/i },
  { name: 'WINNER', re: /(?:\bwinner\b\s*[-–—'‘"(]|위너|mino\b)/i },
  { name: 'BTOB', re: /(?:\bbtob\b|비투비)/i },
  { name: 'NMIXX', re: /(?:\bnmixx\b|엔믹스)/i },
  { name: 'STAYC', re: /(?:\bstayc\b|스테이씨)/i },
  { name: 'KISS OF LIFE', re: /(?:kiss\s*of\s*life|키스오브라이프)/i },
  { name: 'RIIZE', re: /(?:\briize\b|라이즈)/i },
  { name: 'ZEROBASEONE', re: /(?:zerobaseone|\bzb1\b|제로베이스원)/i },
  { name: 'BOYNEXTDOOR', re: /(?:boynextdoor|보이넥스트도어)/i },
  { name: 'DAY6', re: /(?:\bday6\b|데이식스)/i },
  { name: 'DREAMCATCHER', re: /(?:dreamcatcher|드림캐쳐)/i },
  { name: 'OH MY GIRL', re: /(?:oh\s*my\s*girl|오마이걸)/i },
  { name: 'MOMOLAND', re: /(?:momoland|모모랜드)/i },
  { name: 'KATSEYE', re: /(?:\bkatseye\b|캣츠아이)/i },
  { name: 'OnlyOneOf', re: /(?:onlyoneof)/i },
  { name: 'BoA', re: /(?:\bboa\b\s*[-–—'‘"(]|보아)/i },
  { name: 'TVXQ!', re: /(?:\btvxq\b|\bdbsk\b|동방신기)/i },
  { name: 'SMTOWN', re: /(?:\bsm\s*town\b|smtown|hybe\s*labels|yg\s*entertainment|jyp\s*entertainment)/i },
  { name: 'Chungha', re: /(?:chung\s*ha|chungha|청하)/i },
  { name: 'HyunA', re: /(?:hyuna|현아)/i },
  { name: 'Zico', re: /(?:\bzico\b|지코)/i },
  { name: 'Jay Park', re: /(?:jay\s*park|박재범)/i },
  { name: 'AKMU', re: /(?:\bakmu\b|악뮤)/i },
  { name: 'Epik High', re: /(?:epik\s*high|에픽하이)/i },
  { name: 'Favorite', re: /(?:favorite\s*[-–—]?\s*catch\s*me)/i },
  { name: 'AOA', re: /(?:\baoa\b\s*(?:[-–—'‘"]|excuse\s*me|miniskirt|like\s*a\s*cat|heart\s*attack|bingle))/i },
  { name: "Girl's Day", re: /(?:girl['’]?s?\s*day|걸스데이)/i },
  { name: 'EXID', re: /(?:\bexid\b)/i },
  { name: 'miss A', re: /(?:\bmiss\s*a\b)/i },
  { name: '4Minute', re: /(?:\b4minute\b|포미닛)/i },
  { name: '2PM', re: /(?:\b2pm\b\s*[-–—'‘"(])/i },
  { name: 'f(x)', re: /(?:f\(x\)|에프엑스)/i },
  { name: 'SHINHWA', re: /(?:\bshinhwa\b|신화)/i },
  { name: 'Baby V.O.X', re: /(?:baby\s*v\.?\s*o\.?\s*x|베이비복스)/i },
  { name: 'K-POP', re: /(?:k-?pop|[\uac00-\ud7af]{2,}.*(?:official\s*m\/?v|music\s*video|\bmv\b))/i },
];

const JPOP_ARTIST_RULES: Array<{ name: string; re: RegExp }> = [
  { name: 'YOASOBI', re: /(?:\byoasobi\b|ヨアソビ|ikura|ikuta\s*lilas)/i },
  { name: 'Ado', re: /(?:\bado\b\s*(?:[-–—'‘"(【『]|「)|アド)/i },
  { name: 'Kenshi Yonezu', re: /(?:kenshi\s*yonezu|米津玄師|\bhachi\b.*mv)/i },
  { name: 'LiSA', re: /(?:織部里沙|^(?:\[mv\]\s*)?lisa\s*[-–—「『(]|\blisa\s*[-–—]\s*(?:gurenge|homura|crossing\s*field|oath\s*sign|rising\s*hope|akeboshi|unlasting|adamant|catcher|realize)(?!.*mona\s*lisa))/i },
  { name: 'Official HIGE DANdism', re: /(?:official\s*hige\s*dandism|official髭男dism|髭男)/i },
  { name: 'King Gnu', re: /(?:king\s*gnu|millennium\s*parade)/i },
  { name: 'Fujii Kaze', re: /(?:fujii\s*kaze|藤井風)/i },
  { name: 'Mrs. GREEN APPLE', re: /(?:mrs\.?\s*green\s*apple|mrsgreenapple)/i },
  { name: 'Eve', re: /(?:\beve\b\s*(?:mv|music\s*video|musicvideo|-)|[-–—]\s*eve\s*mv|『[^』]+』eve)/i },
  { name: 'Vaundy', re: /(?:\bvaundy\b|バウンディ)/i },
  { name: 'Aimyon', re: /(?:\baimyon\b|あいみょん)/i },
  { name: 'Aimer', re: /(?:\baimer\b|エメ)/i },
  { name: 'RADWIMPS', re: /(?:\bradwimps\b|スパークル|sparkle.*kimi\s*no\s*na)/i },
  { name: 'ONE OK ROCK', re: /(?:one\s*ok\s*rock)/i },
  { name: 'Perfume', re: /(?:\bperfume\b\s*(?:[-–—「『(]|cosmic|electro|fusion|mugen|sweet|monochrome|vitamin|polyrhythm|laser|flash|tokyo\s*girl))/i },
  { name: 'BABYMETAL', re: /(?:babymetal|ベビーメタル)/i },
  { name: 'Hikaru Utada', re: /(?:hikaru\s*utada|utada\s*hikaru|宇多田ヒカル)/i },
  { name: 'Ayumi Hamasaki', re: /(?:ayumi\s*hamasaki|浜崎あゆみ|ayumihamasaki)/i },
  { name: 'Koda Kumi', re: /(?:koda\s*kumi|倖田來未)/i },
  { name: 'Namie Amuro', re: /(?:namie\s*amuro|安室奈美恵)/i },
  { name: 'Kyary Pamyu Pamyu', re: /(?:kyary\s*pamyu\s*pamyu|kpp\s*mv|きゃりーぱみゅぱみゅ|ponponpon)/i },
  { name: 'Creepy Nuts', re: /(?:creepy\s*nuts|bling-bang-bang-born)/i },
  { name: 'ATARASHII GAKKO!', re: /(?:atarashii\s*gakko|新しい学校のリーダーズ)/i },
  { name: 'Yorushika', re: /(?:yorushika|ヨルシカ)/i },
  { name: 'ZUTOMAYO', re: /(?:zutomayo|zutto\s*mayonaka|ずっと真夜中でいいのに)/i },
  { name: 'Arashi', re: /(?:\barashi\b\s*[-–—「『(]|嵐\s*[-–—「])/i },
  { name: 'AKB48', re: /(?:akb48|nogizaka46|乃木坂46|sakurazaka46|hinatazaka46|morning\s*musume|モーニング娘|beginner\s*＜original)/i },
  { name: 'Miki Matsubara', re: /(?:miki\s*matsubara|松原みき)/i },
  { name: 'Mariya Takeuchi', re: /(?:mariya\s*takeuchi|竹内まりや)/i },
  { name: 'Tatsuro Yamashita', re: /(?:tatsuro\s*yamashita|山下達郎)/i },
  { name: 'Anri', re: /(?:\banri\b\s*[-–—「]|杏里)/i },
  { name: 'Daoko', re: /(?:\bdaoko\b)/i },
  { name: 'Reol', re: /(?:\breol\b\s*[-–—「『(])/i },
  { name: 'Chanmina', re: /(?:chanmina|ちゃんみな)/i },
  { name: 'NiziU', re: /(?:\bniziu\b)/i },
  { name: 'SEKAI NO OWARI', re: /(?:sekai\s*no\s*owari|世界の終わり)/i },
  { name: 'BUMP OF CHICKEN', re: /(?:bump\s*of\s*chicken)/i },
  { name: 'ASIAN KUNG-FU GENERATION', re: /(?:asian\s*kung-fu\s*generation)/i },
  { name: "L'Arc-en-Ciel", re: /(?:l['’]?arc-?en-?ciel)/i },
  { name: 'SCANDAL', re: /(?:\bscandal\b\s*[-–—「(]|scandal\s*mv)/i },
  { name: 'BAND-MAID', re: /(?:band-?maid)/i },
  { name: 'KANA-BOON', re: /(?:kana-?boon)/i },
  { name: 'SPYAIR', re: /(?:\bspyair\b)/i },
  { name: 'TUYU', re: /(?:\btuyu\b|ツユ)/i },
  { name: 'Phantom Siita', re: /(?:phantom\s*siita|ファントムシータ)/i },
  { name: 'Kalafina', re: /(?:kalafina|fictionjunction|kaori\s*oda|織田かおり|keiko\s*-\s*be\s*yourself)/i },
  { name: 'H-el-ical//', re: /(?:h-el-ical)/i },
  { name: 'back number', re: /(?:\bback\s*number\b)/i },
  { name: 'sakanaction', re: /(?:sakanaction|サカナクション)/i },
  { name: 'Sheena Ringo', re: /(?:sheena\s*ringo|椎名林檎|tokyo\s*incidents|東京事変)/i },
  { name: 'Gen Hoshino', re: /(?:gen\s*hoshino|星野源)/i },
  { name: 'Yuuri', re: /(?:\byuuri\b|優里)/i },
  { name: 'imase', re: /(?:\bimase\b)/i },
  { name: 'yama', re: /(?:\byama\b\s*[-–—「『(])/i },
  { name: 'milet', re: /(?:\bmilet\b)/i },
  { name: 'Hoshimachi Suisei', re: /(?:hoshimachi\s*suisei|星街すいせい)/i },
  { name: 'Kessoku Band', re: /(?:kessoku\s*band|結束バンド)/i },
  { name: 'ClariS', re: /(?:\bclaris\b|fripSide|garnidelia|\begoist\b|reona\b)/i },
  { name: 'PUFFY', re: /(?:\bpuffy\b\s*[-–—])/i },
  { name: 'Takako Matsu', re: /(?:takako\s*matsu)/i },
  { name: 'Tomomi Yamamoto', re: /(?:tomomi\s*yamamoto|山本智美)/i },
  { name: 'Izumi Kato', re: /(?:加藤いづみ|izumi\s*kato)/i },
  { name: 'MEG', re: /(?:\bmeg\b\s*[-–—]\s*trap)/i },
  { name: 'Wanuka', re: /(?:和ぬか|wanuka)/i },
  { name: 'Denno Meinmein', re: /(?:電脳眠眠猫|桃寝ちのい)/i },
  { name: 'Flow', re: /(?:\bflow\b\s*[-–—「])/i },
  { name: 'MAN WITH A MISSION', re: /(?:man\s*with\s*a\s*mission)/i },
  { name: 'UVERworld', re: /(?:uverworld)/i },
  { name: 'X JAPAN', re: /(?:\bx\s*japan\b|glay\b|luna\s*sea)/i },
  { name: 'Queen Bee', re: /(?:queen\s*bee|女王蜂)/i },
  { name: 'Tatsuya Kitani', re: /(?:tatsuya\s*kitani|キタニタツヤ)/i },
  { name: 'natori', re: /(?:\bnatori\b|なとり)/i },
  { name: 'tuki.', re: /(?:\btuki\.?\b|晩餐歌)/i },
  { name: 'J-POP', re: /(?:j-?pop|邦楽|[\u3040-\u30ff]{2,}.*(?:official\s*(?:music\s*video|video|mv|pv)|\bmv\b|\bpv\b))/i },
];

export function cleanMusicText(raw: string, fallback = ''): string {
  let s = (raw || '')
    .replace(/^(?:y\s*2mate|y2mate|yt1s|ytdown|ssyoutube|savefrom|9convert|bravedown)\.(?:com|is|net|org)\s*[-–—]?\s*/gi, '')
    .replace(/\[?(?:BraveDown\.Com|yt\.savetube\.me|givefastlink|y2mate\.com|y2mate\.is|YTDown\.com|9convert\.com)\]?/gi, '')
    .replace(/\bYouTube\s+Media\b/gi, '')
    .replace(/\(\s*(?:YouTube|Youtube|Vimeo|Video\s*Dailymotion|Dailymotion|Apple\s*Music|Bugs!?)[^)]*\)/gi, '')
    .replace(/\[\s*(?:YouTube|Youtube|Vimeo|Dailymotion|Apple\s*Music|Bugs!?|Sub\s*Espa[nñ]ol[^[\]]*|4K\s*60\s*FPS|4K|UHD|FHD|Master|HIGH|HD|Official\s*MV|MV)[^\]]*\]/gi, '')
    .replace(/[-–—|•]?\s*\b(?:Video\s+Dailymotion|Dailymotion|YouTube\s+WEB-DL|YouTube|Youtube|Vimeo|sjmusic27|HYBE\s*LABELS)\b/gi, '')
    .replace(/\b(?:hls-fastly|dash-akfi|skyfire|WEB-DL|1080pFHR|1080pp|2160p|1080p|720p|480p|360p|4K|8K|30fps|60fps|PR422HQ|ProRes)\b/gi, '')
    .replace(/-[A-Za-z0-9_-]{11}-\d{8,12}$/g, '')
    .replace(/\s+[A-Za-z0-9_-]{11}(?=\s*$)/g, '')
    .replace(/\s*\(\s*[-–—\s]*\)\s*/g, ' ')
    .replace(/\s*\[\s*[-–—\s]*\]\s*/g, ' ')
    .replace(/^[\s\-–—|/]+|[\s\-–—|/]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!s || /^[A-Za-z0-9_-]{8,14}(?:\s+\d{3})?$/.test(s) || /^youtube\b/i.test(s)) {
    return fallback ? cleanMusicText(fallback, '') : '';
  }
  return s;
}

export function classifyKpopOrJpopTrack(
  track: CuratedArchiveMediaTrack & { width?: number }
): VerifiedMusicTrack | null {
  if (!track || !track.identifier || !track.filePath) return null;
  if (/\.ia\.mp4$/i.test(track.filePath)) return null;

  const dur = track.durationSeconds || 0;
  if (dur > 0 && (dur < 60 || dur > 600)) return null;
  if (track.height > 0 && track.height < 360) return null;
  if (track.width && track.height && track.width > 0 && track.width / track.height < 1.5) {
    return null;
  }

  const combinedAll = `${track.itemTitle || ''} | ${track.showTitle || ''} | ${track.filePath || ''} | ${track.identifier || ''}`;
  if (NON_ASIAN_OR_NON_MV_RE.test(combinedAll)) return null;

  // Reject items whose itemTitle itself looks like pure gibberish/numeric hash without fallback
  const itemText = `${track.itemTitle || ''} ${track.filePath || ''}`;
  const isMixedShow = MIXED_DUMP_SHOW_RE.test(track.showTitle || '');
  const primaryText = isMixedShow ? itemText : `${itemText} | ${track.showTitle || ''}`;

  for (const rule of KPOP_ARTIST_RULES) {
    if (rule.re.test(primaryText)) {
      const cleanedItem = cleanMusicText(track.itemTitle, track.showTitle);
      const cleanedShow = cleanMusicText(track.showTitle, rule.name);
      if (!cleanedItem && !cleanedShow) return null;
      return {
        ...track,
        showTitle: isMixedShow ? rule.name : cleanedShow || rule.name,
        itemTitle: cleanedItem || cleanedShow || rule.name,
        genre: 'kpop',
        artistKey: rule.name,
      };
    }
  }

  for (const rule of JPOP_ARTIST_RULES) {
    if (rule.re.test(primaryText)) {
      const cleanedItem = cleanMusicText(track.itemTitle, track.showTitle);
      const cleanedShow = cleanMusicText(track.showTitle, rule.name);
      if (!cleanedItem && !cleanedShow) return null;
      return {
        ...track,
        showTitle: isMixedShow ? rule.name : cleanedShow || rule.name,
        itemTitle: cleanedItem || cleanedShow || rule.name,
        genre: 'jpop',
        artistKey: rule.name,
      };
    }
  }

  return null;
}

function qualityScore(t: VerifiedMusicTrack): number {
  const h = t.height || 0;
  // Prefer clean 1080p/720p H.264 over huge 4K ProRes or low 360p
  if (h === 1080) return 5;
  if (h === 720) return 4;
  if (h >= 1440) return 3;
  if (h === 480) return 2;
  return 1;
}

function normalizeSongKey(t: VerifiedMusicTrack): string {
  const base = cleanMusicText(t.itemTitle, t.showTitle)
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】|『[^』]*』/g, '')
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf\uac00-\ud7af]+/g, '');
  return `${t.genre}:${t.artistKey.toLowerCase()}:${base.slice(0, 48)}`;
}

export function deduplicateVerifiedTracks(tracks: VerifiedMusicTrack[]): VerifiedMusicTrack[] {
  const byFile = new Map<string, VerifiedMusicTrack>();
  for (const t of tracks) {
    const fileKey = `${t.identifier}/${t.filePath}`.toLowerCase();
    const prev = byFile.get(fileKey);
    if (!prev || qualityScore(t) > qualityScore(prev)) {
      byFile.set(fileKey, t);
    }
  }

  const bySong = new Map<string, VerifiedMusicTrack>();
  for (const t of byFile.values()) {
    const songKey = normalizeSongKey(t);
    const prev = bySong.get(songKey);
    if (!prev || qualityScore(t) > qualityScore(prev)) {
      bySong.set(songKey, t);
    }
  }
  return Array.from(bySong.values());
}

function loadCachedHarvestTracks(): VerifiedMusicTrack[] {
  try {
    if (!fs.existsSync(KPOP_JPOP_CACHE_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(KPOP_JPOP_CACHE_FILE, 'utf8')) as CuratedArchiveMediaTrack[];
    if (!Array.isArray(parsed)) return [];
    const out: VerifiedMusicTrack[] = [];
    for (const raw of parsed) {
      const classified = classifyKpopOrJpopTrack(raw);
      if (classified) out.push(classified);
    }
    return out;
  } catch {
    return [];
  }
}

let cachedTracks: VerifiedMusicTrack[] = (() => {
  const merged: VerifiedMusicTrack[] = [];
  for (const raw of KPOP_JPOP_ARCHIVE_TRACKS) {
    const classified = classifyKpopOrJpopTrack(raw);
    if (classified) merged.push(classified);
  }
  for (const raw of loadCachedHarvestTracks()) {
    merged.push(raw);
  }
  return deduplicateVerifiedTracks(merged);
})();

function saveCachedHarvestTracks(tracks: VerifiedMusicTrack[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    // Store all harvested tracks (excluding redundant static duplicates) cleanly
    const staticKeys = new Set(KPOP_JPOP_ARCHIVE_TRACKS.map((t) => `${t.identifier}/${t.filePath}`.toLowerCase()));
    const harvestedOnly = tracks
      .filter((t) => !staticKeys.has(`${t.identifier}/${t.filePath}`.toLowerCase()))
      .slice(0, MAX_HARVESTED_TRACKS)
      .map(({ genre: _g, artistKey: _a, ...rest }) => rest);
    fs.writeFileSync(KPOP_JPOP_CACHE_FILE, JSON.stringify(harvestedOnly));
  } catch {
    // ignore disk write issues
  }
}

export function getVerifiedKpopJpopTracks(): VerifiedMusicTrack[] {
  return cachedTracks;
}

const HARVEST_QUERIES: string[] = [
  // Top requested K-POP & idols (title & subject scoped for clean MVs & MV packs)
  'mediatype:movies AND title:(BIGBANG OR "BIG BANG" OR "G-DRAGON" OR TAEYANG)',
  'mediatype:movies AND title:(BTS OR 방탄소년단 OR Jungkook OR Jimin OR "Agust D" OR "J-Hope") AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:(BLACKPINK OR TWICE OR MISAMO OR EXO OR SEVENTEEN) AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:("Stray Kids" OR NewJeans OR aespa OR "Red Velvet" OR ITZY) AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:(IU OR 아이유 OR PSY OR NCT OR IVE OR "LE SSERAFIM" OR "(G)I-DLE") AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:(ENHYPEN OR TXT OR SHINee OR "Girls Generation" OR SNSD OR "2NE1") AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:(ATEEZ OR BABYMONSTER OR ILLIT OR TREASURE OR MAMAMOO OR LOONA OR EVERGLOW) AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:("Super Junior" OR GOT7 OR "MONSTA X" OR KARA OR "T-ARA" OR SISTAR OR Apink OR WINNER OR iKON OR AOA OR EXID) AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND title:(NMIXX OR STAYC OR "KISS OF LIFE" OR RIIZE OR ZEROBASEONE OR DAY6 OR GFRIEND OR DREAMCATCHER) AND title:(MV OR "Official MV" OR "Music Video")',
  'mediatype:movies AND subject:(kpop OR "k-pop" OR "korean pop") AND title:(MV OR "M/V" OR "Music Video" OR "Official Video")',
  'mediatype:movies AND title:(kpop OR "k-pop") AND title:(MV OR "Music Video" OR "Official")',

  // Popular J-POP artists & hits (title & subject scoped for clean 16:9 MVs/PVs)
  'mediatype:movies AND title:(YOASOBI OR Ado OR "Kenshi Yonezu" OR 米津玄師) AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:("Official HIGE DANdism" OR "King Gnu" OR "Fujii Kaze" OR "Mrs. GREEN APPLE") AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:(Aimyon OR Aimer OR Vaundy OR Eve OR RADWIMPS OR "ONE OK ROCK") AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:(Perfume OR BABYMETAL OR "Hikaru Utada" OR "Ayumi Hamasaki" OR "Namie Amuro" OR "Koda Kumi") AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:("Kyary Pamyu Pamyu" OR "Creepy Nuts" OR "Atarashii Gakko" OR Yorushika OR ZUTOMAYO) AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:(Arashi OR AKB48 OR Nogizaka46 OR Sakurazaka46 OR "Morning Musume" OR "SEKAI NO OWARI" OR "BUMP OF CHICKEN") AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:("Miki Matsubara" OR "Mariya Takeuchi" OR "Tatsuro Yamashita" OR Anri OR Daoko OR Reol OR Chanmina) AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:("ASIAN KUNG-FU GENERATION" OR "L\'Arc-en-Ciel" OR SCANDAL OR "BAND-MAID" OR "KANA-BOON" OR SPYAIR) AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND title:("back number" OR sakanaction OR "Sheena Ringo" OR "Gen Hoshino" OR Yuuri OR imase OR milet OR TUYU) AND title:(MV OR PV OR "Music Video")',
  'mediatype:movies AND subject:(jpop OR "j-pop" OR "japanese pop" OR "city pop") AND title:(MV OR PV OR "Music Video" OR "Official Video")',
  'mediatype:movies AND title:(jpop OR "j-pop" OR 邦楽) AND title:(MV OR PV OR "Music Video")',
];

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

interface ArchiveSearchDoc {
  identifier?: string;
  title?: string;
}

interface ArchiveMetadataFile {
  name?: string;
  format?: string;
  title?: string;
  length?: string | number;
  width?: string | number;
  height?: string | number;
}

function parseLengthSec(val: string | number | undefined): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  if (typeof val !== 'string') return 210;
  if (/^\d+(?:\.\d+)?$/.test(val.trim())) return Math.round(Number(val.trim()));
  const parts = val.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 210;
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  return 210;
}

function extractMvsFromArchiveMetadata(
  identifier: string,
  metaTitle: string,
  files: ArchiveMetadataFile[]
): VerifiedMusicTrack[] {
  const out: VerifiedMusicTrack[] = [];
  for (const f of files) {
    const name = f.name || '';
    if (!/\.mp4$/i.test(name) || /\.ia\.mp4$/i.test(name)) continue;
    const width = Number(f.width) || 0;
    const height = Number(f.height) || 0;
    if (width > 0 && height > 0 && width / height < 1.5) continue;
    if (height > 0 && height < 360) continue;

    const dur = parseLengthSec(f.length);
    if (dur < 60 || dur > 600) continue;

    const baseName = name.split('/').pop()?.replace(/\.mp4$/i, '').replace(/[_]+/g, ' ') || metaTitle;
    const candidate: CuratedArchiveMediaTrack & { width?: number } = {
      id: `harv-${identifier.slice(0, 18)}-${out.length}`,
      showTitle: metaTitle || baseName,
      itemTitle: f.title || baseName,
      identifier,
      filePath: name,
      height: height || 720,
      width: width || undefined,
      durationSeconds: dur,
    };

    const verified = classifyKpopOrJpopTrack(candidate);
    if (verified) {
      verified.id = `${verified.genre === 'kpop' ? 'kp' : 'jp'}-h-${identifier.slice(0, 14)}-${out.length}`;
      out.push(verified);
    }
  }
  return out;
}

let harvestRunning = false;

export function startKpopJpopHarvest(onCatalogExpanded?: (total: number) => void): void {
  if (harvestRunning) return;
  harvestRunning = true;

  const seenIdentifiers = new Set<string>(cachedTracks.map((t) => t.identifier));
  let addedSinceSave = 0;

  const runHarvestPass = async () => {
    try {
      for (let qIdx = 0; qIdx < HARVEST_QUERIES.length; qIdx++) {
        if (cachedTracks.length >= MAX_HARVESTED_TRACKS) break;
        const query = HARVEST_QUERIES[qIdx];

        for (let page = 1; page <= 15; page++) {
          if (cachedTracks.length >= MAX_HARVESTED_TRACKS) break;
          let docs: ArchiveSearchDoc[] = [];
          try {
            const url =
              `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}` +
              `&fl[]=identifier,title&sort[]=downloads+desc&rows=80&page=${page}&output=json`;
            const data = (await fetchJsonWithTimeout(url, 9000)) as {
              response?: { docs?: ArchiveSearchDoc[] };
            };
            docs = data.response?.docs || [];
          } catch {
            break;
          }

          if (docs.length === 0) break;

          const freshDocs = docs.filter((d) => {
            if (!d.identifier || seenIdentifiers.has(d.identifier)) return false;
            const title = d.title || '';
            if (NON_ASIAN_OR_NON_MV_RE.test(title)) return false;
            return true;
          });

          // Process metadata in small concurrent batches
          for (let i = 0; i < freshDocs.length; i += 4) {
            if (cachedTracks.length >= MAX_HARVESTED_TRACKS) break;
            const batch = freshDocs.slice(i, i + 4);
            const results = await Promise.allSettled(
              batch.map(async (doc) => {
                const id = doc.identifier!;
                seenIdentifiers.add(id);
                const meta = (await fetchJsonWithTimeout(
                  `https://archive.org/metadata/${encodeURIComponent(id)}`,
                  8500
                )) as {
                  metadata?: { title?: string | string[] };
                  files?: ArchiveMetadataFile[];
                };
                const rawTitle = Array.isArray(meta.metadata?.title)
                  ? meta.metadata?.title[0]
                  : meta.metadata?.title || doc.title || id;
                const files = Array.isArray(meta.files) ? meta.files : [];
                return extractMvsFromArchiveMetadata(id, String(rawTitle || id), files);
              })
            );

            let batchNew = 0;
            const incoming: VerifiedMusicTrack[] = [];
            for (const r of results) {
              if (r.status === 'fulfilled' && r.value.length > 0) {
                incoming.push(...r.value);
              }
            }

            if (incoming.length > 0) {
              const prevCount = cachedTracks.length;
              cachedTracks = deduplicateVerifiedTracks([...cachedTracks, ...incoming]);
              batchNew = Math.max(0, cachedTracks.length - prevCount);
              addedSinceSave += batchNew;
            }

            if (addedSinceSave >= 40) {
              saveCachedHarvestTracks(cachedTracks);
              addedSinceSave = 0;
              onCatalogExpanded?.(cachedTracks.length);
            }

            await new Promise((r) => setTimeout(r, 150));
          }
        }
      }

      if (addedSinceSave > 0) {
        saveCachedHarvestTracks(cachedTracks);
        addedSinceSave = 0;
        onCatalogExpanded?.(cachedTracks.length);
      }
    } catch {
      // background harvest stays silent
    }
  };

  setTimeout(() => {
    runHarvestPass().catch(() => {});
  }, 4000);

  // Re-run periodic discovery every 45 minutes until full 15k target is reached
  setInterval(() => {
    if (cachedTracks.length < MAX_HARVESTED_TRACKS) {
      runHarvestPass().catch(() => {});
    }
  }, 45 * 60 * 1000);
}
