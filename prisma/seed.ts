import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding RegardsGarmentsERP Postgres database...');

  // 1. Buyers
  const buyers = [
    { code: 'AURORA TEXTILES', name: 'AURORA TEXTILES', country: 'France', contactPerson: 'Pierre Dubois', email: 'purchasing@aurora.fr' },
    { code: 'ZENITH APPAREL', name: 'ZENITH APPAREL CO.', country: 'Italy', contactPerson: 'Marco Rossi', email: 'production@zenithapparel.it' },
    { code: 'CNA', name: 'VANGUARD FASHION LTD.', country: 'Germany', contactPerson: 'Hans Weber', email: 'orders@vanguardfashion.de' },
    { code: 'SUMMIT WEAR', name: 'SUMMIT WEAR INC.', country: 'Spain', contactPerson: 'Sofia Gomez', email: 'info@summitwear.es' },
  ];

  for (const b of buyers) {
    await prisma.buyer.upsert({
      where: { code: b.code },
      update: {},
      create: b,
    });
  }

  const buyerAurora = await prisma.buyer.findUnique({ where: { code: 'AURORA TEXTILES' } });
  const buyerZenith = await prisma.buyer.findUnique({ where: { code: 'ZENITH APPAREL' } });

  // 1b. Buyer Brands
  if ((await prisma.buyerBrand.count()) === 0 && buyerAurora && buyerZenith) {
    await prisma.buyerBrand.createMany({
      data: [
        { buyerId: buyerAurora.id, name: 'Aurora Basic Collection', remarks: 'Essential knitwear basics' },
        { buyerId: buyerZenith.id, name: 'Nordic Winter Tech', remarks: 'Heavy fleece & outerwear' },
        { buyerId: buyerAurora.id, name: 'Pacific Casuals', remarks: 'Menswear polo & woven casual' },
      ],
    });
  }

  // 2. Product Types
  const productTypes = [
    { name: 'Basic T-Shirt', category: 'Knit' },
    { name: 'Polo Shirt', category: 'Knit' },
    { name: 'Drop Shoulder T-Shirt', category: 'Knit' },
    { name: 'Hoodie / Sweatshirt', category: 'Knit' },
    { name: 'Jogger Pant', category: 'Knit' },
    { name: 'Long Sleeve Sweater', category: 'Sweater' },
  ];

  for (const pt of productTypes) {
    await prisma.productType.upsert({
      where: { name: pt.name },
      update: {},
      create: pt,
    });
  }

  // 3. Seasons
  const seasons = [
    { name: 'Summer 2026', code: 'SS26' },
    { name: 'Winter 2026', code: 'AW26' },
    { name: 'Spring 2027', code: 'SP27' },
  ];

  for (const s of seasons) {
    await prisma.season.upsert({
      where: { name: s.name },
      update: {},
      create: s,
    });
  }

  // 4. Garment Parts (11 Anatomical Panels)
  const gmtParts = [
    { name: 'BODY', useArea: 'Body', sortingOrder: 1, considerAsRib: false },
    { name: 'NECK RIB', useArea: 'Trims', sortingOrder: 2, considerAsRib: true },
    { name: 'COLLAR', useArea: 'Trims', sortingOrder: 3, considerAsRib: true },
    { name: 'CUFF', useArea: 'Trims', sortingOrder: 4, considerAsRib: true },
    { name: 'CUFF+BOTTOM', useArea: 'Trims', sortingOrder: 5, considerAsRib: true },
    { name: 'BACK TAPE', useArea: 'Binding', sortingOrder: 6, considerAsRib: false },
    { name: 'HOOD LINING', useArea: 'Body', sortingOrder: 7, considerAsRib: false },
    { name: 'BODY-TOP', useArea: 'Body', sortingOrder: 8, considerAsRib: false },
    { name: 'BODY-BOTTOM', useArea: 'Body', sortingOrder: 9, considerAsRib: false },
    { name: 'FRONT+BACK PART', useArea: 'Body', sortingOrder: 10, considerAsRib: false },
    { name: 'BODY+NECK BINDING', useArea: 'Binding', sortingOrder: 11, considerAsRib: false },
  ];

  for (const gp of gmtParts) {
    await prisma.garmentPart.upsert({
      where: { name: gp.name },
      update: {},
      create: gp,
    });
  }

  // 5. Job Serial Format (idempotent)
  if ((await prisma.jobSerialFormat.count()) === 0) {
    await prisma.jobSerialFormat.create({
      data: {
        company: 'Regards Fashion Ltd.',
        pattern1: 'YY',
        pattern2: 'Buyer',
        pattern3: '0001',
        separator: '-',
        sameForPo: true,
      },
    });
  }

  // 6. Production Lines
  const lines = [
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-01', lineNumber: 'Line-01' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-01', lineNumber: 'Line-02' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-02', lineNumber: 'Line-03' },
    { factoryName: 'Regards Fashion Ltd.', floorName: 'Floor-02', lineNumber: 'Line-04' },
  ];

  for (const l of lines) {
    await prisma.productionLine.upsert({
      where: {
        factoryName_floorName_lineNumber: {
          factoryName: l.factoryName,
          floorName: l.floorName,
          lineNumber: l.lineNumber,
        },
      },
      update: {},
      create: l,
    });
  }

  // 7. Sample Style & Purchase Order
  if (buyerAurora) {
    const style = await prisma.style.upsert({
      where: {
        buyerId_styleNo: {
          buyerId: buyerAurora.id,
          styleNo: 'PU0481UOAY17',
        },
      },
      update: {},
      create: {
        buyerId: buyerAurora.id,
        styleNo: 'PU0481UOAY17',
        description: 'MEN BASIC ROUND NECK T-SHIRT 100% COTTON',
        productType: 'Basic T-Shirt',
        season: 'Summer 2026',
        department: 'Men',
        smv: 6.5,
        fobPrice: 3.45,
        targetCm: 0.85,
        currency: 'USD',
      },
    });

    if ((await prisma.styleFabricBom.count({ where: { styleId: style.id } })) === 0) {
      await prisma.styleFabricBom.create({
        data: {
          styleId: style.id,
          gmtPartName: 'BODY',
          fabricStructure: 'Single Jersey',
          yarnCount: '30/1 Ne Carded',
          gsm: 160,
          composition: '100% Cotton',
          dyeingType: 'Piece Dye',
          consumptionPerDzn: 2.45,
          wastagePct: 5.0,
        },
      });
    }

    const po = await prisma.purchaseOrder.upsert({
      where: {
        poNo_styleId: {
          poNo: 'PO-2026-00412',
          styleId: style.id,
        },
      },
      update: {},
      create: {
        buyerId: buyerAurora.id,
        styleId: style.id,
        poNo: 'PO-2026-00412',
        jobNo: '26-AU-0001',
        orderDate: new Date('2026-11-01'),
        shipmentDate: new Date('2026-12-15'),
        orderQty: 25000,
        unitPrice: 3.45,
        excessCutPct: 3.0,
        status: 'Confirmed',
      },
    });

    if ((await prisma.poBreakdown.count({ where: { poId: po.id } })) === 0) {
      const sizes = ['S', 'M', 'L', 'XL', 'XXL'];
      const colors = ['NAVY BLUE', 'WHITE', 'HEATHER GREY'];
      for (const c of colors) {
        for (const s of sizes) {
          await prisma.poBreakdown.create({
            data: {
              poId: po.id,
              colorName: c,
              colorCode: c === 'NAVY BLUE' ? '#000080' : c === 'WHITE' ? '#FFFFFF' : '#808080',
              sizeLabel: s,
              quantity: Math.floor(25000 / (colors.length * sizes.length)),
            },
          });
        }
      }
    }
  }

  // 8. Employees & Payroll Master
  const employeesData = [
    {
      empCode: 'EMP-00101',
      empName: 'Md. Nazrul Islam',
      designation: 'Floor In-charge',
      department: 'Sewing',
      section: 'Sewing Floor',
      category: 'Staff',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 32000,
      dateOfJoining: new Date('2022-01-15'),
      proximityCard: 'CRD-88210',
      payMode: 'Bank Transfer (DBBL)',
      phone: '+880 1711 111111',
      status: 'Active',
    },
    {
      empCode: 'EMP-00102',
      empName: 'Md. Al-Amin',
      designation: 'Senior Sewing Operator',
      department: 'Sewing',
      section: 'Line-01',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 16500,
      dateOfJoining: new Date('2023-05-01'),
      proximityCard: 'CRD-88214',
      payMode: 'bKash / Mobile',
      phone: '+880 1722 222222',
      status: 'Active',
    },
    {
      empCode: 'EMP-00105',
      empName: 'Nasima Akter',
      designation: 'Quality Inspector',
      department: 'Finishing',
      section: 'Packing Line',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Line-01',
      grossSalary: 18000,
      dateOfJoining: new Date('2023-08-10'),
      proximityCard: 'CRD-88220',
      payMode: 'Bank Transfer (DBBL)',
      phone: '+880 1733 333333',
      status: 'Active',
    },
    {
      empCode: 'EMP-00108',
      empName: 'Abdul Karim',
      designation: 'Cutter Helper',
      department: 'Cutting',
      section: 'Spreading Table',
      category: 'Worker',
      floorName: 'Floor-01',
      lineNumber: 'Table-01',
      grossSalary: 14500,
      dateOfJoining: new Date('2024-02-01'),
      proximityCard: 'CRD-88231',
      payMode: 'Cash',
      phone: '+880 1744 444444',
      status: 'Active',
    },
  ];

  for (const emp of employeesData) {
    await prisma.employeePayroll.upsert({
      where: { empCode: emp.empCode },
      update: {},
      create: emp,
    });
  }

  // 9. Attendance Records
  const allEmps = await prisma.employeePayroll.findMany();
  const attendDate = new Date('2026-11-27T00:00:00Z');
  for (const emp of allEmps) {
    const isLate = emp.empCode === 'EMP-00102';
    const isAbsent = emp.empCode === 'EMP-00108';
    await prisma.attendanceRecord.upsert({
      where: {
        empCode_attendDate: {
          empCode: emp.empCode,
          attendDate,
        },
      },
      update: {},
      create: {
        empId: emp.id,
        empCode: emp.empCode,
        attendDate,
        inTime: isAbsent ? '-' : isLate ? '08:15 AM' : '07:56 AM',
        outTime: isAbsent ? '-' : isLate ? '07:00 PM' : '05:00 PM',
        lateMinutes: isLate ? 15 : 0,
        workingHours: isAbsent ? 0 : 8.0,
        overtimeHours: isLate ? 2.5 : emp.empCode === 'EMP-00101' ? 1.5 : 0,
        earlyOut: false,
        status: isAbsent ? 'A' : isLate ? 'L' : 'P',
        shiftName: 'General 8H',
      },
    });
  }

  // 10. Leave Applications
  if ((await prisma.leaveApplication.count()) === 0) {
    const alAmin = allEmps.find((e) => e.empCode === 'EMP-00102');
    const nasima = allEmps.find((e) => e.empCode === 'EMP-00105');
    if (alAmin) {
      await prisma.leaveApplication.create({
        data: {
          empId: alAmin.id,
          empCode: alAmin.empCode,
          leaveType: 'Casual Leave (CL)',
          startDate: new Date('2026-11-28'),
          endDate: new Date('2026-11-29'),
          totalDays: 2,
          reason: 'Family urgent medical emergency',
          status: 'Pending',
          currentLevel: 2,
          finalApproved: false,
          appliedBy: 'Self',
        },
      });
    }
    if (nasima) {
      await prisma.leaveApplication.create({
        data: {
          empId: nasima.id,
          empCode: nasima.empCode,
          leaveType: 'Earned Leave (EL)',
          startDate: new Date('2026-12-01'),
          endDate: new Date('2026-12-05'),
          totalDays: 5,
          reason: 'Annual earned leave encashment / travel',
          status: 'Approved',
          currentLevel: 1,
          finalApproved: true,
          appliedBy: 'Proxy Line Supervisor',
        },
      });
    }
  }

  // 11. Manpower Budget Lock
  const budgets = [
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Sewing', section: 'Sewing Line', lineNumber: 'Line-01', designationGroup: 'Sewing Operator', existingManpower: 48, budgetManpower: 50 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Cutting', section: 'Spreading Table', lineNumber: 'Table-01', designationGroup: 'Cutter Man', existingManpower: 12, budgetManpower: 12 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Worker', department: 'Finishing', section: 'Iron & Poly', lineNumber: 'Finishing Line-01', designationGroup: 'Iron Man', existingManpower: 16, budgetManpower: 18 },
    { unit: 'Regards Fashion Ltd.', empCategory: 'Staff', department: 'Merchandising', section: 'Knit Team', lineNumber: '-', designationGroup: 'Merchandiser', existingManpower: 6, budgetManpower: 8 },
  ];

  for (const b of budgets) {
    await prisma.manpowerBudget.upsert({
      where: {
        unit_department_section_designationGroup: {
          unit: b.unit,
          department: b.department,
          section: b.section,
          designationGroup: b.designationGroup,
        },
      },
      update: {},
      create: b,
    });
  }

  // 12. Manpower Requisitions
  if ((await prisma.manpowerRequisition.count()) === 0) {
    await prisma.manpowerRequisition.createMany({
      data: [
        {
          requisitionNo: 'RFL-MPREQ-0000001',
          unit: 'Regards Fashion Ltd.',
          department: 'Sewing',
          section: 'Line-01',
          lineNumber: 'Line-01',
          existingCount: 48,
          budgetCount: 50,
          requiredCount: 2,
          status: 'Approved',
          remarks: 'Urgent replenishment for Line-01 bottleneck',
        },
        {
          requisitionNo: 'RFL-MPREQ-0000002',
          unit: 'Regards Fashion Ltd.',
          department: 'Finishing',
          section: 'Iron & Poly',
          lineNumber: 'Finishing Line-01',
          existingCount: 16,
          budgetCount: 18,
          requiredCount: 2,
          status: 'Pending',
          remarks: 'Peak shipment carton packing requirement',
        },
      ],
    });
  }

  // 13. Multi-Level Approval Groups
  if ((await prisma.approvalGroup.count()) === 0) {
    await prisma.approvalGroup.create({
      data: {
        groupName: 'Floor Leave Approval Hierarchy',
        factoryName: 'Regards Fashion Ltd.',
        approvalType: 'Leave Application',
        levelsCount: 2,
        members: {
          create: [
            { levelNumber: 2, username: 'PRODUCTION', userRole: 'Floor Line In-charge (Reviewer)' },
            { levelNumber: 1, username: 'SUPERADMIN', userRole: 'Factory GM / Super Admin (Final Approver)' },
          ],
        },
      },
    });
    await prisma.approvalGroup.create({
      data: {
        groupName: 'Manpower Requisition Workflow',
        factoryName: 'Regards Fashion Ltd.',
        approvalType: 'Manpower Requisition',
        levelsCount: 3,
        members: {
          create: [
            { levelNumber: 3, username: 'PLANNER', userRole: 'Department Head (Recommendation)' },
            { levelNumber: 2, username: 'HRADMIN', userRole: 'HR & Payroll Controller (Budget Verify)' },
            { levelNumber: 1, username: 'SUPERADMIN', userRole: 'Managing Director (Final Budget Lock)' },
          ],
        },
      },
    });
  }

  // 14. Daily Finishing Target
  if ((await prisma.dailyFinishingTarget.count()) === 0) {
    await prisma.dailyFinishingTarget.create({
      data: {
        factoryName: 'Regards Fashion Ltd.',
        floorName: 'Floor-01',
        lineNo: 'Line-01',
        targetDate: new Date('2026-11-27T08:00:00Z'),
        targetHour: 8.0,
        targetEfficiencyPct: 85.0,
        qualityManCount: 2,
        ironManCount: 4,
        suckerManCount: 2,
        polyManCount: 4,
        packingManCount: 4,
        remarks: 'Standard export finishing plan',
        allocations: {
          create: [
            {
              buyerName: 'AURORA TEXTILES',
              styleNo: 'PU0481UOAY17',
              poNo: 'PO-2026-00412',
              orderQty: 25000,
              dayTarget: 1600,
              targetPerHour: 200,
              requiredHour: 8.0,
              efficiencyPct: 85,
              remarks: 'Standard poly pack carton ratio 24 pcs',
            },
          ],
        },
      },
    });
  }

  console.log('Seed completed successfully across all ERP & HRMS tables.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
