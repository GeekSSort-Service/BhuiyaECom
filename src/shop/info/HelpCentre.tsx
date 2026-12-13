// The help centre's body: a section per topic, each question a closed Disclosure (native details: no script, and
// find-in-page opens a closed answer). No shared `name`, so several answers can stay open (the accordion guide advises it).
import { Disclosure } from "@/shop/ui/Disclosure"
import { HelpContact, type HelpContactProps } from "./HelpContact"
import type { HelpGroup } from "./help"

type Props = { groups: HelpGroup[]; contact?: HelpContactProps }

export function HelpCentre({ groups, contact }: Props) {
  return (
    <div className="help-centre">
      {groups.map((group) => (
        <section key={group.id} className="help-topic" aria-labelledby={`help-${group.id}`}>
          <h2 id={`help-${group.id}`}>{group.title}</h2>
          <div className="help-questions">
            {group.questions.map((item) => (
              <Disclosure key={item.question} summary={item.question}>
                <p>{item.answer}</p>
                {item.link && (
                  <p className="help-link">
                    <a href={item.link.href}>{item.link.label}</a>
                  </p>
                )}
              </Disclosure>
            ))}
          </div>
        </section>
      ))}
      {contact && <HelpContact {...contact} />}
    </div>
  )
}
