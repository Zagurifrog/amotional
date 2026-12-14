/* Amotional — the cast.
   Every agent has a definition file in /agents/<id>.md (the same name as its id).
   kind: orchestrator | agent | rule | decider | twin                          */
window.CAST = {
  amy:          { he:"איימי",   en:"Amy",          kind:"orchestrator", role:"מנתבת · Orchestrator", c:"#e8b4c8", img:"amy",
                  short:"קוראת את המשפט הגולמי, מחליטה מי רלוונטי ומתדרכת אותו." },
  kore:         { he:"קור",     en:"Kore",         kind:"decider",      role:"מקבל ההחלטות · Decider", c:"#d8dce8", img:"cortex",
                  short:"מקבל את כל התשובות ונותן שורה תחתונה אחת." },
  joy:          { he:"שמחה",    en:"Joy",          kind:"agent", role:"מחוללת רעיונות", c:"#e8c766", img:"joy",
                  short:"ארבעים רעיונות לפגישה. קודם רחב, אחר כך מצמצמים." },
  anticipation: { he:"ציפייה",  en:"Anticipation", kind:"agent", role:"בונה התוכנית", c:"#e09a5e", img:"anticipation",
                  short:"מכירה את טל ואת המשפחה, והופכת רעיון לתוכנית." },
  sadness:      { he:"עצב",     en:"Sadness",      kind:"agent", role:"שומר הזיכרון", c:"#6f93d6", img:"sadness",
                  short:"זוכר הכל ומסכם שיחות. איימי שואלת אותו כשהיא צריכה זיכרון." },
  fear:         { he:"פחד",     en:"Fear",         kind:"agent", role:"מה יכול להשתבש", c:"#a597d6", img:"fear",
                  short:"לולאת משוב שמחפשת איפה מפספסים." },
  disgust:      { he:"גועל",    en:"Disgust",      kind:"agent", role:"שומרת הסטנדרט", c:"#a2b56a", img:"disgust",
                  short:"לא מתלהבת משום דבר. פוסלת מה שלא עומד בסטנדרט." },
  anger:        { he:"כעס",     en:"Anger",        kind:"agent", role:"נחוש ונחרץ", c:"#d97373", img:"anger",
                  short:"מביא לשולחן את מה שטל לא תמיד מצליח להביא." },
  surprise:     { he:"הפתעה",   en:"Surprise",     kind:"agent", role:"ביקורת עלויות", c:"#6cc7bd", img:"surprise",
                  short:"שלא תהיה הפתעה בחשבון בסוף החודש." },
  trust:        { he:"אמון",    en:"Trust",        kind:"rule",  role:"חוק שרץ תמיד · Rule", c:"#82c79a", img:"trust",
                  short:"לא סוכן אלא חוק. רץ ברקע של כל שיחה." },
  optimo:       { he:"אופטימו", en:"Optimo",       kind:"twin",  role:"התאום האופטימי", c:"#e39bbd", img:"twins", pos:"18% 20%",
                  short:"הגרסה האופטימית, בנתיב המהיר." },
  pessimo:      { he:"פסימו",   en:"Pessimo",      kind:"twin",  role:"התאום הפסימי", c:"#97a2c9", img:"twins", pos:"82% 20%",
                  short:"הגרסה הפסימית, בנתיב המהיר." }
};

/* Order in the side rail's agent list */
window.CAST_ORDER = ["amy","joy","anticipation","sadness","fear","disgust","anger","surprise","trust","kore","optimo","pessimo"];
