function lookup(id, question, expected, record) {
  const data = Array.from({ length: 70 }, (_, i) => record(i));
  return { id, request: question + '\n' + JSON.stringify(data), expected };
}

export const development = [
  lookup('dev-seeds', 'Which storage_drawer_label goes with seed_lot_number S206? Reply with only the value.', 'D128', i => ({
    seed_lot_number: `S${201 + i}`,
    common_plant_name: ['squash', 'pepper', 'bean', 'pea', 'lettuce'][i % 5],
    year_of_harvest: 2022 + i % 4,
    growing_site_type: ['garden', 'farm', 'greenhouse'][i % 3],
    number_of_packets: 10 + i % 19,
    seeds_per_packet: [25, 50, 100][i % 3],
    storage_drawer_label: `D${100 + (43 * i + 7) % 97}`,
    latest_germination_percent: 80 + i % 21
  })),
  lookup('dev-theater', 'What is the control_panel_channel for stage_light_tag L434? Give me just the value.', 'C231', i => ({
    fixture_beam_style: ['spot', 'flood', 'wash'][i % 3],
    control_panel_channel: `C${200 + (29 * i + 15) % 97}`,
    mounting_rail_position: ['front', 'rear', 'left', 'right'][i % 4],
    stage_light_tag: `L${400 + i}`,
    fixture_power_watts: [100, 150, 200, 250, 300][i % 5],
    color_filter_name: ['amber', 'blue', 'green', 'clear'][i % 4],
    months_since_service: 1 + i % 6,
    safety_cable_status: i % 9 ? 'secure' : 'pending'
  })),
  lookup('dev-bikes', 'For repair_ticket_number R767, return only the bicycle_parking_tag.', 'B478', i => ({
    service_package_name: ['basic', 'standard', 'premium'][i % 3],
    repair_ticket_number: `R${701 + i}`,
    bicycle_frame_size_cm: 48 + 2 * (i % 7),
    bicycle_brake_type: ['disc', 'rim', 'drum'][i % 3],
    bicycle_parking_tag: `B${400 + (67 * i + 21) % 97}`,
    estimated_labor_minutes: [30, 45, 60][i % 3],
    replacement_part_count: i % 5,
    assigned_service_bay: 1 + i % 4
  }))
];
