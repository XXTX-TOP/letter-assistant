// Original fictional data. Telephone and email are not live contact routes.
const gbExamples = (() => {
  const shared = {
    sender:'Alderwick Neighbourhood Service', returnAddress:'2 Sample Square, Alderwick, ZZ1 1ZZ',
    contact:'repairs@example.org', date:'2026-03-04', recipient:'Sam O’Neill',
    address:'Flat 4\n8 Example Lane',town:'Alderwick',postcode:'ZZ1 2ZZ',name:'Sam',
    signer:'Resident support team'
  };
  return {
    reply:{...shared,reference:'ENQ-0041',subject:'The light outside your flat',
      answer:'Thank you for reporting the fault. We have replaced the light above the entrance to your block.',
      detail:'Our electrician found a loose connection. The light now switches on at dusk.',
      action:'You do not need to do anything. If the light goes out again, email us with the date and time you noticed the fault.'},
    notice:{...shared,reference:'LFT-0027',subject:'A short change to your lift service',
      change:'We will close the east lift for maintenance. The west lift will stay open.',
      when:'The work is at 8 Example Lane on 12 March 2026, from 10am to midday.',
      action:'Please use the west lift during the work. If you need help getting to it, email our team before the visit so we can arrange support.'},
    decision:{...shared,reference:'RMP-0018',subject:'Your request for a second handrail',
      outcome:'We have agreed to fit a second handrail on the entrance ramp.',
      reasons:'Our survey showed there is room for a handrail on both sides without narrowing the path.',
      action:'We will write to you by 18 March 2026 to confirm the installation date.',
      review:'If we have misunderstood your request, email our team and tell us what we missed. We will ask another surveyor to review it.'}
  };
})();
if (typeof module!=='undefined') module.exports=gbExamples;
