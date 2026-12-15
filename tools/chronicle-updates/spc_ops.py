# SPC-type actors: hooks are <li> items in system.privatenotes.
#  ('li-replace', field, marker, newHtml) — replace the <li> whose text contains marker
#  ('li-add', field, newHtml)             — append an <li> to the last <ul> in the field
#  ('p-append', field, newHtml)           — append a paragraph at the end of the field
SPC_OPS = {
  'Victor Bengazi': [
    ('li-replace', 'privatenotes', "disappearance at the end of her performance",
     "<li>Astraea vanished after her set (Session One) and was gone for two nights. Vic called anyone present that night, checked hospitals and leaned on Cal. She is back in Las Vegas now, injured and changed, and he will want an explanation she can't give him. He will be terrifying when protective.</li>"),
    ('li-add', 'privatenotes',
     "<li>Astraea Vasiliou promised a stranger, Tyler Oakley, a seasonal maintenance worker who lost his job, a shot at work at Vic's. If Tyler turns up asking for her, Vic hires a man who has seen things he can't explain and who knows Astraea's face from the worst night of his life.</li>"),
  ],
  'Ambrose': [
    ('li-add', 'privatenotes',
     "<li>On the night of the Prince's salon, Ambrose waited in prayer through the whole viewing party, received Graves quietly, and asked whether he had come through stronger in faith. He advised humility and strength. Graves told him they would have words later, with Elijah Navarro at the center of that conversation. When the bets were paid out, Ambrose asked leave to go; Sal dismissed him with orders to check in with Miriam Heller. He nodded to Graves on his way out. He has not yet told Graves that he is dying.</li>"),
  ],
}

# Plain field updates on an actor's system data (and the Forge's stored sheet)
SHEET_OPS = {
  'Sienna Chambers': {'system.headers.sire': 'Evelyn Rockefeller', 'sheet.sire': 'Evelyn Rockefeller'},
}
