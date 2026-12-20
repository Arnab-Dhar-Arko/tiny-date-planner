"""Builds public/privacy.html and public/delete-account.html from src/legal/policy.ts. Run: python3 scripts/gen-legal.py"""
import re, html, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = (root / "src/legal/policy.ts").read_text()
contact = re.search(r'CONTACT_EMAIL = "([^"]+)"', src).group(1)
updated = re.search(r'POLICY_UPDATED = "([^"]+)"', src).group(1)
sections = []
for m in re.finditer(r'\{ heading: "([^"]+)", body: \[(.*?)\] \}', src, re.S):
    lines = re.findall(r'(?:"((?:[^"\\]|\\.)*)"|`([^`]*)`)', m.group(2))
    sections.append((m.group(1), [(a or b).replace("${CONTACT_EMAIL}", contact) for a, b in lines]))
style = '''<style>:root{color-scheme:light dark;--bg:#f4f3f8;--card:#fff;--ink:#1d1c22;--muted:#5b5966;--accent:#c80053;--line:#e7e5ee}
@media(prefers-color-scheme:dark){:root{--bg:#17161b;--card:#222128;--ink:#f1f0f5;--muted:#b0aeb9;--line:#34323c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 18px 56px}header{display:flex;gap:14px;align-items:center;margin-bottom:20px}header img{width:56px;height:56px}
h1{margin:0;font-size:32px;line-height:1.1;letter-spacing:-.02em}h2{margin:0 0 6px;font-size:19px}section{margin:0 0 14px;padding:18px;background:var(--card);border:1px solid var(--line);border-radius:16px}
p{margin:0 0 8px}p:last-child{margin:0}.muted{color:var(--muted)}a{color:var(--accent)}</style>'''
def page(title, inner):
    return f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · TravelTab</title><link rel="icon" href="icons/icon.svg">{style}</head>
<body><main><header><img src="icons/icon.svg" alt=""><div><h1>{title}</h1><p class="muted">TravelTab · last updated {updated}</p></div></header>
{inner}
</main></body></html>
'''
mail = f'<a href="mailto:{contact}">{contact}</a>'
priv = "".join(f"<section><h2>{html.escape(h)}</h2>" + "".join(f"<p>{html.escape(l)}</p>" for l in b) + "</section>" for h, b in sections).replace(html.escape(contact), mail)
(root / "public/privacy.html").write_text(page("Privacy policy", priv))
dele = f'''<section><h2>How to delete your TravelTab account and data</h2>
<p>TravelTab stores your account and all your trips only on your own phone. There is no copy on any server.</p>
<p><b>In the app:</b> open TravelTab, go to <b>Settings › Account › Delete account</b>, enter your password and confirm. Your account, trips, expenses and bill photos are deleted from the phone immediately.</p>
<p><b>Without the app:</b> uninstalling TravelTab from your phone deletes all of its data.</p></section>
<section><h2>What is deleted</h2><p>Everything: your name, email, password and PIN, every trip, expense, note, place, travel companion name and bill photo. Nothing is kept.</p></section>
<section><h2>Need help?</h2><p>Email {mail} and we'll answer within a few days. Because we hold none of your data, we can't delete it for you, but we can help you do it.</p></section>'''
(root / "public/delete-account.html").write_text(page("Delete your account", dele))
print("privacy sections:", len(sections))
