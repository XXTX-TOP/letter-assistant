// Embedded beside regionalCatalog. The correspondence language is independent of UI preferences.
function batchGbRules(spec, prefs) {
  if (spec.group !== 'GB' || spec.document !== letterGB.locale || !Object.hasOwn(letterGB.templates, spec.id))
    throw Error('英国批量规则仅适用于现有英国英文函件。');

  // Sample sheet only. Never fill missing input from the example or infer a review deadline.
  const sample = {
    sender:'Example Courtyard Services', returnAddress:'1 Sample Square\nExampleton\nZZ1 1ZZ',
    contact:'courtyard@example.invalid', date:'2027-03-08', recipient:'Sample Resident',
    address:'Flat 3\n6 Sample Square', town:'Exampleton', postcode:'ZZ1 2ZZ',
    name:'Resident', signer:'Courtyard support team',
    ...({
      reply:{
        reference:'DEMO-ENQ-001', subject:'The entrance light in Sample Square',
        answer:'We have replaced the light above the entrance to your block.',
        detail:'We found a faulty lamp.\nWe tested the new light after dark.',
        action:'If the light goes out again, email us with the time you noticed the fault.'
      },
      notice:{
        reference:'DEMO-LIFT-002', subject:'Lift maintenance at 6 Sample Square',
        change:'We will take the east lift out of service for a routine check.',
        when:'The work will take place at 6 Sample Square on 12 March 2027 from 10am to midday.',
        action:'Please use the west lift. Email us if you need help reaching it.'
      },
      decision:{
        reference:'DEMO-REQ-003', subject:'Your request for a cycle stand',
        outcome:'We have agreed to install a cycle stand in the courtyard.',
        reasons:'We measured the space beside the garden wall.\nA stand there will leave the path clear.',
        action:'We will write to you when we have arranged a date for the work.',
        review:'If you disagree, email our team with your reasons and ask us to review the decision.'
      }
    })[spec.id]
  };
  const example = Object.fromEntries(spec.keys.map(k => [k, sample[k]]));
  // "Please quote … when you contact us" is a contact reference, not an outgoing document number.
  return {
    example, required:[], number:'',
    help:'参考号只填联系时引用的编号，称呼不含 Dear，地址可在单元格内换行'+
      (spec.id === 'decision' ? '，复核方式及适用时限须按实际政策核定。' : '。'),
    validate(v) {
      letterGB.blocks({kind:spec.id, values:v});
      if (/^Dear\s+\S/i.test(v.name.trim())) throw Error('称呼只填 Dear 后的内容，系统会自动添加 Dear。');
      if (/^Please\s+quote\s+\S/i.test(v.reference.trim())) throw Error('参考号只填编号，无需添加 Please quote。');
    },
    probes(v) {
      // The writer formats the ISO date, uppercases both postal lines and skips blank lines.
      return spec.keys.filter(k => k !== 'date').flatMap(k => {
        const text = v[k].trim();
        return (k === 'town' || k === 'postcode' ? text.toUpperCase() : text)
          .split(/\r\n?|\n/).filter(line => line.trim());
      });
    }
  };
}
