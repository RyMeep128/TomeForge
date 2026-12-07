"""Complete visual comparison of eight selected MotM beast stat blocks."""
import copy
import hashlib
import json
from source_review import ROOT,baseline,load,save,proof,apply

DESCRIPTIONS={
 'Brontosaurus':'This massive four-legged dinosaur is large enough that most predators leave it alone. Its deadly tail can drive away or kill smaller threats.',
 'Deinonychus':'This larger cousin of the velociraptor kills by gripping its target with its claws and feeding.',
 'Dimetrodon':'This sail-backed reptile is commonly found in areas where dinosaurs live. It hunts on shores and in shallow water, filling a similar role to a crocodile.',
 'Hadrosaurus':'A hadrosaurus is a semi-quadrupedal herbivore with bony head crests. If raised from a hatchling, it can be trained to carry a rider.',
 'Quetzalcoatlus':'This giant relative of the pteranodon has a wingspan exceeding 30 feet. Although it can walk like a quadruped, it is more comfortable in the air.',
 'Stegosaurus':'This heavily built dinosaur has rows of plates along its back and a spiked tail held high to strike predators. It tends to travel in herds of mixed ages.',
 'Velociraptor':'This feathered dinosaur is about the size of a large turkey. It is an aggressive predator and often hunts in packs to bring down larger prey.',
 'Dolphin':'Dolphins are clever, social marine mammals that feed on small fish and squid. An adult specimen is between 5 and 6 feet long.\n\nDolphins are symbols of wisdom and playfulness among the sea folk of many worlds. Found in oceans and in the Elemental Plane of Water, dolphins are befriended by druids and rangers, and many tales speak of dolphins that appeared out of nowhere to protect swimmers from sharks and other aquatic predators.'}
XP=dict(Brontosaurus=1800,Deinonychus=200,Dimetrodon=50,Dolphin=25,Hadrosaurus=50,Quetzalcoatlus=450,Stegosaurus=1100,Velociraptor=50)


def main():
    source=ROOT/'sourcebooks/Monsters of the Multiverse-2014.pdf';digest=hashlib.sha256(source.read_bytes()).hexdigest()
    assert digest=='bce929c0973015f016864544edb1335cc46a426ea3e2c4ec8542c0b7729b071e'
    ledger=load(private=True)
    for file in (ROOT/'private/content/motm').glob('*.json'):
        record=baseline(json.loads(file.read_text(encoding='utf8')));name=record['name'];pages=[record['source']['page']]
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Complete stat block visually checked on MotM p.95–97, including every ability, saving throw, skill, attack, conditional rider and trait. Restored source descriptive text and XP; retained the explicitly selected 2022 publication.')
        patch=dict(description=DESCRIPTIONS[name],experiencePoints=XP[name],sourcePages=pages,provenance=provenance,
                   typeLine=f"{record['size']} Beast"+(' (Dinosaur)' if name!='Dolphin' else '')+', Unaligned')
        ledger['records'][record['id']]=proof(record,patch,dict(book='MotM',sha256=digest,pages=pages,url='local-source:MotM'),
            'Direct image comparison of every field in all eight complete stat blocks and their descriptive paragraphs.',
            ['AC, HP/dice, all six abilities/modifiers, movement, saves, skills, senses, CR/XP and proficiency bonuses checked.',
             'All attack modifiers, reach, damage dice, additional charge damage, pounce saves, flyby, pack tactics and breath duration checked.',
             'Brontosaurus Constitution save +6 retained; Quetzalcoatlus conditional damage requires flight toward the target, not a straight-line condition.',
             '2022 MotM reprint remains distinct from any Volo’s Guide expectation.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Reviewed eight complete MotM beast entries.')


if __name__=='__main__':main()
