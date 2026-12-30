import type { MemoryLink, MemoryNode } from '../types/constellation';
import { addDaysFromDate, getTodayIso } from '../utils/checkin';

export function createSampleData(baseDate: Date = new Date()): {
  nodes: MemoryNode[];
  links: MemoryLink[];
} {
  const createdAt = baseDate.toISOString();
  const todayIso = getTodayIso(baseDate);

  const nodes: MemoryNode[] = [
    {
      id: 'sample_01',
      title: 'Burned out at agency job',
      note: 'Sixty-hour weeks drained my energy and cut into time with family. I do not want to repeat that pace.',
      x: -65,
      y: -55,
      emotion: 'sadness',
      secondaryEmotion: 'anger',
      intensity: 7,
      domains: ['Work/Study', 'Family'],
      status: 'past',
      checkInDate: null,
      answers: [
        {
          question: 'What did this experience teach you?',
          reply: 'Steady boundaries matter more than chasing every urgent client request.',
          date: todayIso,
        },
      ],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
    {
      id: 'sample_02',
      title: 'Built 6-month emergency fund',
      note: 'Consistent monthly transfers gave me real breathing room and lowered baseline money stress.',
      x: -35,
      y: 70,
      emotion: 'calm',
      secondaryEmotion: null,
      intensity: 6,
      domains: ['Finance'],
      status: 'past',
      checkInDate: null,
      answers: [],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
    {
      id: 'sample_03',
      title: 'Evening app prototype gaining testers',
      note: 'Twelve people tried the demo this week and sent thoughtful feedback. It feels energizing after work.',
      x: 0,
      y: 60,
      emotion: 'joy',
      secondaryEmotion: 'anxiety',
      intensity: 7,
      domains: ['Work/Study'],
      status: 'present',
      checkInDate: null,
      answers: [],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
    {
      id: 'sample_idea_04',
      title: 'Quit job to focus on app',
      note: 'Exciting upside for creative focus, but stepping away from steady income raises real anxiety.',
      x: 75,
      y: 40,
      emotion: 'anxiety',
      secondaryEmotion: 'joy',
      intensity: 8,
      domains: ['Finance', 'Work/Study'],
      status: 'possible',
      checkInDate: addDaysFromDate(baseDate, 14),
      answers: [],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
    {
      id: 'sample_05',
      title: 'Review runway budget with partner',
      note: 'Need to map out worst-case monthly costs and agree on a comfort floor before making any leap.',
      x: 20,
      y: 50,
      emotion: 'anxiety',
      secondaryEmotion: null,
      intensity: 6,
      domains: ['Finance', 'Family'],
      status: 'possible',
      // Deliberately 5 days overdue so loading samples demonstrates the check-in -> waiting flow immediately
      checkInDate: addDaysFromDate(baseDate, -5),
      answers: [],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
    {
      id: 'sample_06',
      title: 'Host monthly dinner with close friends',
      note: 'Easy, low-pressure way to stay connected and keep life feeling bigger than work.',
      x: 45,
      y: 75,
      emotion: 'joy',
      secondaryEmotion: null,
      intensity: 5,
      domains: ['Friends', 'Family'],
      status: 'possible',
      checkInDate: addDaysFromDate(baseDate, 10),
      answers: [],
      createdAt,
      updatedAt: createdAt,
      isSample: true,
    },
  ];

  const links: MemoryLink[] = [
    {
      id: 'sample_link_01',
      fromId: 'sample_01',
      toId: 'sample_idea_04',
      type: 'led_to',
      reason: 'Burnout at the agency sparked the desire to build something on my own terms.',
      isSample: true,
    },
    {
      id: 'sample_link_02',
      fromId: 'sample_02',
      toId: 'sample_idea_04',
      type: 'supports',
      reason: 'Having six months of savings makes taking a measured leap less fragile.',
      isSample: true,
    },
    {
      id: 'sample_link_03',
      fromId: 'sample_05',
      toId: 'sample_idea_04',
      type: 'conflicts',
      reason: 'Jumping before completing the runway check with my partner creates avoidable stress.',
      isSample: true,
    },
    {
      id: 'sample_link_04',
      fromId: 'sample_03',
      toId: 'sample_idea_04',
      type: 'supports',
      reason: 'Early tester interest provides modest signal that the prototype solves a real need.',
      isSample: true,
    },
  ];

  return { nodes, links };
}
