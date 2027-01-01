import type { Lang } from './i18n';

/**
 * Plain-language display labels for internal technical status identifiers.
 * Internal database/API enum strings stay unchanged so existing workflows remain reliable.
 */

const HOUSEHOLD_STATUS_MAP: Record<string, Record<Lang, string>> = {
  'Confirmed Safe': {
    English: 'Family Has Confirmed They Are Safe',
    Telugu: 'కుటుంబం తాము సురక్షితంగా ఉన్నామని తెలిపింది',
    Hindi: 'परिवार ने सुरक्षित होने की पुष्टि की है',
  },
  'Assistance Required': {
    English: 'Family Has Requested Emergency Help',
    Telugu: 'కుటుంబం అత్యవసర సహాయం కోరింది',
    Hindi: 'परिवार ने आपातकालीन मदद माँगी है',
  },
  'No Response': {
    English: 'Family Has Not Responded to the Safety Check',
    Telugu: 'భద్రతా విచారణకు కుటుంబం ఇంకా స్పందించలేదు',
    Hindi: 'परिवार ने सुरक्षा जाँच का जवाब नहीं दिया है',
  },
  'Not Yet Contacted': {
    English: 'Waiting for the Family to Confirm Their Safety',
    Telugu: 'కుటుంబం తమ భద్రతను తెలియజేయడం కోసం వేచి ఉన్నాము',
    Hindi: 'परिवार द्वारा सुरक्षा की पुष्टि का इंतज़ार है',
  },
};

const HOUSEHOLD_STATUS_SHORT: Record<string, Record<Lang, string>> = {
  'Confirmed Safe': { English: 'Confirmed Safe', Telugu: 'సురక్షితం', Hindi: 'सुरक्षित' },
  'Assistance Required': { English: 'Needs Help', Telugu: 'సహాయం కావాలి', Hindi: 'मदद चाहिए' },
  'No Response': { English: 'Has Not Responded', Telugu: 'స్పందించలేదు', Hindi: 'जवाब नहीं मिला' },
  'Not Yet Contacted': { English: 'Waiting for Update', Telugu: 'సమాచారం కోసం వేచి ఉంది', Hindi: 'पुष्टि बाक़ी है' },
};

const ALERT_STATUS_MAP: Record<string, Record<Lang, string>> = {
  Draft: {
    English: 'Written — Waiting to Be Checked',
    Telugu: 'రాయబడింది — పరిశీలన కోసం ఉంది',
    Hindi: 'लिखी गई — जाँच के लिए प्रतीक्षारत',
  },
  'Authority Review': {
    English: 'Being Reviewed by Senior Officer',
    Telugu: 'సీనియర్ అధికారి పరిశీలనలో ఉంది',
    Hindi: 'वरिष्ठ अधिकारी द्वारा समीक्षा में है',
  },
  Approved: {
    English: 'Approved — Ready to Send to Villages',
    Telugu: 'ఆమోదించబడింది — గ్రామాలకు పంపడానికి సిద్ధం',
    Hindi: 'स्वीकृत — गाँवों को भेजने के लिए तैयार',
  },
  Published: {
    English: 'Sent Live to the Public',
    Telugu: 'ప్రజలకు పంపబడింది',
    Hindi: 'जनता को भेज दी गई है',
  },
  Cancelled: {
    English: 'All Clear — Warning Ended',
    Telugu: 'ప్రమాదం తొలగింది — హెచ్చరిక ముగిసింది',
    Hindi: 'ख़तरा टला — चेतावनी समाप्त',
  },
};

const TASK_STATUS_MAP: Record<string, Record<Lang, string>> = {
  Pending: {
    English: 'Assigned — Waiting for Volunteer to Accept',
    Telugu: 'కేటాయించబడింది — వాలంటీర్ అంగీకారం కోసం ఉంది',
    Hindi: 'सौंपा गया — स्वयंसेवक की स्वीकृति का इंतज़ार',
  },
  Accepted: {
    English: 'Accepted — Preparing to Leave',
    Telugu: 'అంగీకరించబడింది — బయలుదేరడానికి సిద్ధం',
    Hindi: 'स्वीकार किया गया — निकलने की तैयारी',
  },
  'On the Way': {
    English: 'On the Way to Location',
    Telugu: 'ప్రదేశానికి దారిలో ఉన్నారు',
    Hindi: 'स्थान के रास्ते में हैं',
  },
  Reached: {
    English: 'Reached the Location',
    Telugu: 'ప్రదేశానికి చేరుకున్నారు',
    Hindi: 'स्थान पर पहुँच गए हैं',
  },
  'In Progress': {
    English: 'Helping the Family / Working on Issue',
    Telugu: 'కుటుంబానికి సహాయం చేస్తున్నారు',
    Hindi: 'परिवार की मदद / कार्य जारी है',
  },
  Completed: {
    English: 'Resolved & Finished',
    Telugu: 'పరిష్కరించబడింది & పూర్తయింది',
    Hindi: 'समाधान पूरा हुआ',
  },
  Escalated: {
    English: 'Needs Heavy Rescue — Escalated to Officer',
    Telugu: 'పెద్ద రెస్క్యూ అవసరం — అధికారికి తెలియజేశారు',
    Hindi: 'अतिरिक्त बचाव चाहिए — अधिकारी को भेजा गया',
  },
};

const SEVERITY_MAP: Record<string, Record<Lang, string>> = {
  Critical: { English: 'Very Urgent', Telugu: 'చాలా అత్యవసరం', Hindi: 'अत्यंत गंभीर' },
  High: { English: 'High Danger', Telugu: 'అధిక ప్రమాదం', Hindi: 'उच्च ख़तरा' },
  Medium: { English: 'Moderate Danger', Telugu: 'మధ్యస్థ ప్రమాదం', Hindi: 'मध्यम ख़तरा' },
  Low: { English: 'Low / Watch', Telugu: 'తక్కువ / జాగ్రత్త', Hindi: 'कम / सतर्कता' },
};

const PACKET_STATUS_MAP: Record<string, string> = {
  Received: 'Received — Waiting for Officer Review',
  Acknowledged: 'Seen by Officer',
  Dispatched: 'Rescue Team Assigned',
};

const CALL_STATUS_MAP: Record<string, string> = {
  Logged: 'Call Recorded — Needs Follow-up',
  'Callback Completed': 'Officer Called the Family Back',
  Dispatched: 'Rescue Team Assigned',
};

const VOLUNTEER_AVAILABILITY_MAP: Record<string, string> = {
  Available: 'Ready for Assignment',
  'On Task': 'Currently Helping a Family',
  Offline: 'Not on Duty Right Now',
};

export function householdStatusLabel(status: string, lang: Lang = 'English'): string {
  return HOUSEHOLD_STATUS_MAP[status]?.[lang] || status;
}

export function householdStatusShort(status: string, lang: Lang = 'English'): string {
  return HOUSEHOLD_STATUS_SHORT[status]?.[lang] || status;
}

export function alertStatusLabel(status: string, lang: Lang = 'English'): string {
  return ALERT_STATUS_MAP[status]?.[lang] || status;
}

export function taskStatusLabel(status: string, lang: Lang = 'English'): string {
  return TASK_STATUS_MAP[status]?.[lang] || status;
}

export function severityLabel(severity: string, lang: Lang = 'English'): string {
  return SEVERITY_MAP[severity]?.[lang] || severity;
}

export function packetStatusLabel(status: string): string {
  return PACKET_STATUS_MAP[status] || status;
}

export function callStatusLabel(status: string): string {
  return CALL_STATUS_MAP[status] || status;
}

export function volunteerAvailabilityLabel(availability: string): string {
  return VOLUNTEER_AVAILABILITY_MAP[availability] || availability;
}

export function relayChannelLabel(channel: string): string {
  if (channel === 'Offline Mesh Relay') return 'Sent Through a Volunteer';
  if (channel === 'Offline Queue') return 'Saved Without Internet & Sent Later';
  if (channel === 'SMS Gateway') return 'Received by SMS';
  if (channel === 'LoRa Gateway') return 'Received from Village Radio Box';
  return channel;
}
