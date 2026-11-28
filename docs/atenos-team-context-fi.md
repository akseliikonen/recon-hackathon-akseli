# Atenos · tiimin tilannekuva 28.11.2026

## Koko backendin perusta

[Strategic Response Simulation](strategic-response-simulation.md) määrittää koko backendin toimintalogiikan. Hallitus tai johtoryhmä voi esimerkiksi verrata ensimmäisen myymälän avaamista ja verkkokaupalla aloittamista. Kilpailijat, asiakkaat, viranomaiset ja kumppanit reagoivat valintaan yritys- ja Suomi-aineiston pohjalta. Malli päivittää tilanteen, ja johto valitsee vastatoimen. Seuraava kierros alkaa näiden päätösten, viivästyneiden vaikutusten ja yllätysten muokkaamasta tilanteesta. Yrityksen sisäisiä reaktioita voidaan mallintaa näiden rinnalla.

Lopuksi backend vertaa kokonaisia päätöspolkuja ja tuottaa toteutussuunnitelmat, varasuunnitelmat, päätöspisteet, riskit ja seurattavat signaalit. Demo voi esittää etukäteen lasketut haarat. Kierrosmäärä, pisteytys ja esitysmuoto ovat joustavia.

**Päätös: keskitytään seuraavaksi agenttijärjestelmään, joka simuloi yrityksen laajentumista Suomeen.** Keskusteluhetkellä aikaa arvioitiin olevan noin kolme tuntia. Demon on tarkoitus näyttää backendin oikeasti tuottama analyysi. Tulokset ja vaihtoehtoiset päätöshaarat voi laskea etukäteen. Live-syötteitä tai uutta malliajoa esityksen aikana ei tarvita.

## Mitä johtoryhmä tekisi?

Ehdotettu sotapeli on hallituksen ja johtoryhmän työkalu yhteisen strategiapäätöksen käsittelyyn. Johto valitsee siirron, toimijat reagoivat, ja johto päättää seuraavan siirtonsa muuttuneessa tilanteessa. Esitystavan pitäisi tehdä seuraukset ymmärrettäviksi ilman tarpeetonta pelillistämistä. Tiimi arvioi, että muutkin voivat päätyä sotapeli-ideaan. Demon arvo näkyy siinä, kuinka hyvin agenttien reaktiot perustuvat yrityksen ja Suomen tietoihin.

1. Yrityksestä kootaan perustiedot, kuten liikevaihto, myymälämalli ja kapasiteettitavoite. Järjestelmä muodostaa Suomen maaprofiilin.
2. Johto vertailee kahta tai kolmea siirtoa. Esimerkkejä ovat ensimmäisen myymälän avaaminen, verkkokaupalla aloittaminen tai paikallisen kilpailijan ostaminen. Muita päätöksiä voisivat olla rajattu pilotti vai nopea laajentuminen sekä oman jakelukeskuksen perustaminen Suomeen.
3. Ehdotuksessa on neljä noin kuuden kuukauden kierrosta. Kukin toimija on oma agenttinsa ja reagoi sille annettuihin tietoihin. Sisäinen reaktio voisi olla Ruotsin maajohdon vastustus budjetin siirrolle. Ulkoinen muutos voisi olla kilpailijan vastatoimi tai lakimuutos Suomessa.
4. Johto voi palata aiempaan kierrokseen, vaihtaa siirtoa ja vertailla hyötyjä, haittoja ja uhkia. Ihminen voisi halutessaan pelata kilpailijan, esimerkiksi Motonetin, roolia tekoälyn avustamana. Agentti voisi myös ehdottaa seuraavaa tutkittavaa siirtoa. Keskustelun Puuilo–Vaasa-karttaesimerkki oli havainnollistus, jonka paikkansapitävyys pitäisi tarkistaa ennen käyttöä.

## Backendin tietopohja

Yritysprofiilia varten kerättäisiin saatavilla olevat julkiset yritystiedot. Puuttuvat henkilöstötiedot voidaan generoida demoa varten ja merkitä synteettisiksi. Esimerkiksi tiimin kielivalmius voisi vaikuttaa siihen, kuinka nopeasti paikallinen asiakaspalvelu käynnistyy. Synteettisen tiimin ominaisuudet ovat skenaario-oletuksia.

Laajemman tuotteen Suomen tietopohjaan kaavailtiin lainsäädäntöä, noin kymmenen vuoden artikkeliaineistoa, ajankohtaisia uutisia ja valtion tiedotteita. Demossa voidaan käyttää etukäteen koottua aineistoa. Tekninen ydinkysymys on, miten agentit yhdistävät yrityksen tiedot ja Suomen olosuhteet sekä siirtävät päätösten seuraukset seuraavan kierroksen lähtötilanteeksi. Sama vaikutusoletus voi toimia eri tavoin eri toimialoilla ja markkinatilanteissa.

## Demon esitystapa on auki

Yksi ehdotus oli näyttää valmis analyysi verkkosivulla tai pitch deckissä ilman yleisön syötteitä. Toinen näkemys korosti, että johtoryhmän täytyy voida kokeilla omia päätöksiään. Klikattava, etukäteen laskettu päätöspuu yhdistäisi nämä ajatukset. Esittäjä voisi vaihtaa haaraa ja näyttää heti, mikä agentin reaktio tai liiketoimintavaikutus muuttui.

Tiimi muisteli Junction-demoa, jossa uusi haku kesti noin kolme minuuttia ja katkaisi esityksen rytmin. Tästä syntyi ajatus esiladatuista tuloksista. Verkkosivun ja pitch deckin välillä ei tehty lopullista valintaa. Neljän kierroksen rakenne, ihmisen pelaama kilpailija ja karttanäkymä ovat ehdotuksia. Vahvistettu toteutusprioriteetti on backend.

[Aiempi tekninen tutkimus ja kokeet](research/finland-entry.md) · [Atenosin alkuperäinen tehtävänanto](briefs/atenos.md)
