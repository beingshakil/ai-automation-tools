OK, NEED TO ADD THE LOGIC:

WHEN TO GIVE SYSTEM PROMPT:
- ALWAYS CHECK THE LINK IS exactly "https://claude.ai/new" BEFORE INSERTING SYSTEM PROMPT


WHEN TO GIVE USER DATA:
- ADD A CHECKBOX OPTION IN AI CONFIGURATION SETTINGS MENU THAT IF CHECKED: 
    - ALWAYS CHECK THE PREVIOUS RESPONSE IS "OK" OR MARKDOWN CODE BLOCK BEFORE GIVING USER DATA, SEE THE DEMO HTML OF RESPONSE IN THE SCREENSHOT AND @a.html file

======================
- only give the modified code lines in markdown code blocks
- also give a trace where to place the code in the file
- strictly, dont edit any files
- give reply in bangla with emoticons
- use multiple agents parallelly to speed up the process



- ALWAYS CHECK and validate, if THE LINK IS exactly "https://claude.ai/new" then dont insert and send user data
- ALWAYS (whether its first or last every single time) validate THE PREVIOUS RESPONSE IS "OK" OR a "MARKDOWN CODE BLOCK" BEFORE GIVING USER DATA,if not then try to validate 3 times, if fails then move to a  https://claude.ai/new page and insert system prompt and user data 
- if any batch is failed to scrape then move to a  https://claude.ai/new page and insert system prompt and user data and try to scrape that batch again, this process will continue 3 times until the batch is successfully scraped

 SEE THE DEMO HTML OF RESPONSE IN THE SCREENSHOT AND @a.html file
 