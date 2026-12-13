"use client";

import { useState } from "react";
import { X } from "lucide-react";

interface TeamMember {
  id: "bobby" | "rakhi";
  name: string;
  roleLines: string[];
  image: string;
  paragraphs: string[];
}

const TEAM_MEMBERS: TeamMember[] = [
  {
    id: "bobby",
    name: "Bobby Sabharwal",
    roleLines: ["FOUNDER, MANAGING", "DIRECTOR & CEO", "HAVOC GROUP"],
    image: "/team/bobby.jpeg",
    paragraphs: [
      "Bobby Sabharwal is the Founder, Managing Director and CEO of Havoc Group. His journey in aeromodelling began at the age of 15, driven by a deep passion for radio-controlled model aircraft, including RC planes and helicopters.",
      "With decades of hands-on experience in aeromodelling, he transformed his passion into several innovative ventures, including Havoc Hobby, Havoc RC FunZone, Havoc Sim Podium, Havoc Fun School and Havoc Aviation.",
      "His journey has evolved from aeromodelling and RC aviation to professional flight simulators and aviation education. Through Havoc Aviation, the Group is now expanding into pilot training support through ground school classes and advanced flight simulator training.",
      "From Aeromodelling to Aviation, Bobby Sabharwal's journey has been driven by passion, innovation and a vision to make hobby technology, simulation and aviation education more accessible in India while inspiring the next generation of aviation enthusiasts and aspiring pilots."
    ]
  },
  {
    id: "rakhi",
    name: "Rakhi",
    roleLines: ["JOINT DIRECTOR", "HAVOC GROUP"],
    image: "/team/rekha.jpeg",
    paragraphs: [
      "Rakhi serves as the Joint Director of Havoc Group, playing an important role in the Group's leadership, administration and continued expansion. Working alongside Founder, Managing Director and CEO Bobby Sabharwal, she contributes to strategic planning, operational coordination and the development of new business ventures.",
      "Since the establishment of Havoc Hobby Center in 2016, the organisation has grown from a specialised hobby destination into a diversified group of innovative ventures. These include Havoc Hobby, Havoc RC FunZone, Havoc Sim Podium, Havoc Fun School and Havoc Aviation.",
      "Rakhi's commitment, organisational leadership and support have contributed to the Group's journey from RC hobbies and aeromodelling to experiential entertainment, professional flight and racing simulation, aviation education, ground-school learning and simulator-based pilot training.",
      "As Joint Director, she remains committed to strengthening the Group's operations, supporting its team and helping transform ambitious ideas into meaningful experiences. Her vision is to contribute towards building Havoc Group as a trusted name in hobbies, simulation, education and aviation while inspiring young minds and aspiring pilots across India."
    ]
  }
];

export default function TeamPage() {
  const [selectedMember, setSelectedMember] = useState<TeamMember | null>(null);

  return (
    <div className="bg-white text-[#0d1b2a] pt-24 pb-20 flex-grow">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Header Section */}
        <div className="text-center mb-12 max-w-3xl mx-auto">
          <h1 className="text-3xl sm:text-5xl font-heading font-black tracking-tight text-[#0d1b2a] uppercase">
            LEADERSHIP
          </h1>
        </div>

        {/* Team Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-14 md:gap-12 max-w-4xl mx-auto">
          {TEAM_MEMBERS.map((member) => (
            <div key={member.id} className="flex flex-col items-center text-center">
              <button
                type="button"
                onClick={() => setSelectedMember(member)}
                title={`Click to view ${member.name}'s bio`}
                className="w-48 h-48 sm:w-56 sm:h-56 rounded-full overflow-hidden mb-6 border-4 border-gray-100 shadow-lg bg-white cursor-pointer hover:border-[#ff5a1f]/50 hover:scale-[1.03] transition-all focus:outline-none focus:ring-4 focus:ring-[#ff5a1f]/20"
              >
                <img src={member.image} alt={member.name} className="w-full h-full object-cover" />
              </button>
              <h2 className="text-2xl sm:text-3xl font-heading font-black mb-1.5 tracking-tight text-[#0d1b2a]">
                {member.name}
              </h2>
              <p className="text-xs sm:text-sm tracking-widest font-semibold uppercase text-[#ff5a1f] leading-relaxed">
                {member.roleLines.map((line, i) => (
                  <span key={i}>
                    {line}
                    {i < member.roleLines.length - 1 && <br />}
                  </span>
                ))}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Bio Modal Card */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/55 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setSelectedMember(null)}
        >
          <div
            className="relative w-full max-w-xl max-h-[85vh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-6 sm:p-10 text-left animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedMember(null)}
              aria-label="Close bio"
              className="absolute top-5 right-5 p-2 rounded-full text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden mb-5 border-2 border-gray-100 shadow-md">
              <img
                src={selectedMember.image}
                alt={selectedMember.name}
                className="w-full h-full object-cover"
              />
            </div>

            <h2 className="text-2xl sm:text-3xl font-heading font-black text-[#0d1b2a] tracking-tight mb-1">
              {selectedMember.name}
            </h2>
            <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#ff5a1f] leading-snug mb-6">
              {selectedMember.roleLines.join(" ").replace("HAVOC GROUP", "")}
              <br />
              HAVOC GROUP
            </p>

            <div className="space-y-4 text-gray-600 text-sm sm:text-base leading-relaxed font-medium">
              {selectedMember.paragraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
