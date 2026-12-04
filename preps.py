#!/usr/bin/env python3
"""Verbs + prepositions: verbs whose preposition isn't the one an English speaker
would guess (pensar EN, enamorarse DE, casarse CON...), and verbs that take none
where English has one (buscar = look FOR). One sentence each, English and Spanish.

Same voices and clip store as verbs.py (free, Kokoro on the Pi); existing clips
are reused. Output: web/verbs/preps.json, clips in web/verbs/clips/.

  python preps.py

In the Spanish, {verb} and [preposition] are marked so the page can color them.
"""

import json
import re
import sys

from verbs import OUT, Speaker

# group id, title, note, [(verb + prep, meaning, the trap, English, Spanish)]
GROUPS = [
    ("en", "en", "Where English says about, of, into, to, or nothing", [
        ("pensar en", "to think about", "not pensar sobre", "I'm always thinking about you.", "Siempre {pienso} [en] ti."),
        ("consistir en", "to consist of", "not consistir de", "The plan consists of three steps.", "El plan {consiste} [en] tres pasos."),
        ("fijarse en", "to notice", "", "Did you notice the color?", "¿Te {fijaste} [en] el color?"),
        ("entrar en", "to go into, to enter", "English has no preposition (Latin America also says entrar a)", "We went into the restaurant.", "{Entramos} [en] el restaurante."),
        ("tardar en", "to take (time) to", "not tardar a", "It took him an hour to arrive.", "{Tardó} una hora [en] llegar."),
        ("convertirse en", "to turn into", "", "The caterpillar turned into a butterfly.", "La oruga se {convirtió} [en] mariposa."),
        ("confiar en", "to trust", "English has no preposition", "I trust my sister.", "{Confío} [en] mi hermana."),
        ("quedar en", "to agree to", "", "We agreed to meet at eight.", "{Quedamos} [en] vernos a las ocho."),
    ]),
    ("de", "de", "Where English says with, on, at, to, or nothing", [
        ("enamorarse de", "to fall in love with", "not con", "She fell in love with her neighbor.", "Se {enamoró} [de] su vecino."),
        ("depender de", "to depend on", "not en", "It depends on the weather.", "{Depende} [del] tiempo."),
        ("reírse de", "to laugh at", "not a", "Don't laugh at me.", "No te {rías} [de] mí."),
        ("acordarse de", "to remember", "English has no preposition", "I don't remember his name.", "No me {acuerdo} [de] su nombre."),
        ("olvidarse de", "to forget", "English has no preposition", "I forgot my keys.", "Me {olvidé} [de] las llaves."),
        ("darse cuenta de", "to realize", "English has no preposition", "I realized the mistake.", "Me {di cuenta} [del] error."),
        ("disfrutar de", "to enjoy", "English has no preposition", "We enjoyed the trip.", "{Disfrutamos} [del] viaje."),
        ("despedirse de", "to say goodbye to", "not a", "He said goodbye to his friends.", "Se {despidió} [de] sus amigos."),
        ("tratar de", "to try to", "not a", "I'm trying to sleep.", "Estoy {tratando} [de] dormir."),
        ("dejar de", "to stop (doing)", "", "I stopped smoking.", "{Dejé} [de] fumar."),
        ("acabar de", "to have just (done)", "", "I just ate.", "{Acabo} [de] comer."),
        ("quejarse de", "to complain about", "not sobre", "She complains about everything.", "Se {queja} [de] todo."),
        ("encargarse de", "to take care of", "", "I'll take care of the tickets.", "Yo me {encargo} [de] los boletos."),
        ("salir de", "to leave (a place)", "English has no preposition", "We left the house at seven.", "{Salimos} [de] casa a las siete."),
        ("cambiar de", "to change (your mind, clothes...)", "English has no preposition", "I changed my mind.", "{Cambié} [de] opinión."),
    ]),
    ("a", "a", "Where English says in, like, or nothing", [
        ("llegar a", "to arrive in, at", "not en", "We arrived in Madrid at night.", "{Llegamos} [a] Madrid de noche."),
        ("asistir a", "to attend", "English has no preposition", "I attended the meeting.", "{Asistí} [a] la reunión."),
        ("parecerse a", "to look like", "not como", "You look like your mother.", "Te {pareces} [a] tu madre."),
        ("oler a", "to smell like", "not como", "The kitchen smells like coffee.", "La cocina {huele} [a] café."),
        ("saber a", "to taste like", "not como", "This tastes like chicken.", "Esto {sabe} [a] pollo."),
        ("jugar a", "to play (a game, a sport)", "English has no preposition (Latin America often drops it too)", "The kids play soccer.", "Los niños {juegan} [al] fútbol."),
        ("acercarse a", "to approach", "English has no preposition", "The dog approached the door.", "El perro se {acercó} [a] la puerta."),
        ("acostumbrarse a", "to get used to", "", "I got used to the cold.", "Me {acostumbré} [al] frío."),
        ("negarse a", "to refuse to", "", "He refused to pay.", "Se {negó} [a] pagar."),
        ("atreverse a", "to dare to", "", "I don't dare to jump.", "No me {atrevo} [a] saltar."),
        ("renunciar a", "to quit, to give up", "English has no preposition", "She quit her job.", "{Renunció} [a] su trabajo."),
    ]),
    ("con", "con", "Where English says about, on, into, at, or nothing", [
        ("soñar con", "to dream about", "not de", "Last night I dreamed about my grandmother.", "Anoche {soñé} [con] mi abuela."),
        ("casarse con", "to marry", "English has no preposition", "She married a doctor.", "Se {casó} [con] un médico."),
        ("contar con", "to count on", "not en", "You can count on us.", "Puedes {contar} [con] nosotros."),
        ("encontrarse con", "to run into", "", "I ran into Ana at the market.", "Me {encontré} [con] Ana en el mercado."),
        ("chocar con", "to crash into", "not en", "The car crashed into a tree.", "El coche {chocó} [con] un árbol."),
        ("quedarse con", "to keep", "English has no preposition", "Keep the change.", "{Quédate} [con] el cambio."),
        ("enojarse con", "to get angry at", "not a", "My boss got angry at us.", "Mi jefe se {enojó} [con] nosotros."),
        ("conformarse con", "to settle for", "not por", "I'll settle for a coffee.", "Me {conformo} [con] un café."),
    ]),
    ("por", "por", "Where English says about or in", [
        ("preocuparse por", "to worry about", "not sobre", "Don't worry about me.", "No te {preocupes} [por] mí."),
        ("preguntar por", "to ask about (someone)", "not sobre", "Your father asked about you.", "Tu padre {preguntó} [por] ti."),
        ("interesarse por", "to be interested in", "not en", "He's interested in history.", "Se {interesa} [por] la historia."),
    ]),
    ("none", "no preposition", "English has one, Spanish doesn't", [
        ("buscar", "to look for", "not buscar por", "I'm looking for my keys.", "{Busco} mis llaves."),
        ("esperar", "to wait for", "not esperar por", "We're waiting for the bus.", "{Esperamos} el autobús."),
        ("pedir", "to ask for", "not pedir por", "I asked for the check.", "{Pedí} la cuenta."),
        ("escuchar", "to listen to", "no a, unless it's a person", "I listen to music every day.", "{Escucho} música todos los días."),
        ("mirar", "to look at", "no a, unless it's a person", "Look at the sky.", "{Mira} el cielo."),
        ("pagar", "to pay for", "not pagar por (usually)", "Who paid for dinner?", "¿Quién {pagó} la cena?"),
    ]),
]

MARK = re.compile(r"\{([^}]+)\}|\[([^\]]+)\]")


def parts(marked):
    """"Siempre {pienso} [en] ti." -> plain text and [[text, kind]]: kind "v" verb, "p" preposition."""
    out, at = [], 0
    for m in MARK.finditer(marked):
        if marked[at:m.start()].strip():
            out.append([marked[at:m.start()].strip(), ""])
        out.append([m.group(1) or m.group(2), "v" if m.group(1) else "p"])
        at = m.end()
    rest = marked[at:].strip()
    if rest and re.fullmatch(r"[.,;:!?]+", rest) and out:  # trailing punctuation sticks to the last part
        out[-1][0] += rest
    elif rest:
        out.append([rest, ""])
    return " ".join(t for t, _ in out), out


def main():
    spk = Speaker()
    out = {"groups": []}
    for gid, title, note, items in GROUPS:
        print(title, file=sys.stderr)
        rows = []
        for verb, meaning, trap, en, marked in items:
            es, ps = parts(marked)
            rows.append({"verb": verb, "meaning": meaning, "trap": trap, "en": en, "en_clip": spk.clip(en, "en"),
                         "es": es, "clip": spk.clip(es, "es"), "parts": ps})
        out["groups"].append({"id": gid, "title": title, "note": note, "items": rows})
    (OUT / "preps.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"done, {sum(len(g['items']) for g in out['groups'])} verbs, {spk.made} new clips", file=sys.stderr)


if __name__ == "__main__":
    main()
